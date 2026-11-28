#!/bin/bash
# Ek saath bahut requests: double-spend nahi hona chahiye
B=${BASE:-http://localhost:3111}/api; AP=${ADMIN_PASSWORD:-Adm1nPass99}; R=$RANDOM
tk(){ python3 -c "import sys,json;print(json.load(sys.stdin)['token'])"; }
P(){ curl -s --max-time 25 -X POST "$B$1" -H "Authorization: Bearer $2" -H 'Content-Type: application/json' -d "$3"; }
AD=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"admin@gamearena.in\",\"password\":\"$AP\"}" | tk)
U=$(curl -s -X POST $B/register -H 'Content-Type: application/json' -d "{\"email\":\"race$R@gmail.com\",\"password\":\"secret1\"}" | tk)
P /admin/pms $AD '{"name":"UPI","detail":"shop@upi"}' >/dev/null
PM=$(curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['pms'][-1]['id'])")
dep(){ P /deposit $U "{\"amount\":$1,\"mode\":\"upi\",\"method\":$PM,\"utr\":\"RACE$R$2\"}" >/dev/null
 D=$(curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print([d['id'] for d in json.load(sys.stdin)['S']['deps'] if d['r']=='RACE$R$2'][0])"); P /admin/deposits/$D/approve $AD '{}' >/dev/null; }
dep 10 a
P /admin/contests $AD '{"game":"BGMI","mode":"4v4","fee":10,"prize":50,"rounds":1}' >/dev/null
C=$(curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['contests'][0]['id'])")
echo "== 8 parallel joins, 10 coins, fee 10 -> exactly 1 OK"
for i in 1 2 3 4 5 6 7 8; do P /join $U "{\"contestId\":$C,\"team\":\"A\",\"nm\":\"x\",\"gid\":\"1\"}" > /tmp/race_j$i.out & done; wait
for f in /tmp/race_j?.out; do cat $f; echo; done | grep . | sed 's/.*"msg":"\([^"]*\)".*/OK: \1/; s/.*"error":"\([^"]*\)".*/ERR: \1/' | sort | uniq -c
echo "== 8 parallel withdrawals of 10 with 10 coins -> exactly 1 OK"
dep 10 b
for i in 1 2 3 4 5 6 7 8; do P /withdraw $U '{"amount":10,"mode":"upi","upi":"me@upi"}' > /tmp/race_w$i.out & done; wait
for f in /tmp/race_w?.out; do cat $f; echo; done | grep . | sed 's/.*"msg":"\([^"]*\)".*/OK: \1/; s/.*"error":"\([^"]*\)".*/ERR: \1/' | sort | uniq -c
curl -s $B/state -H "Authorization: Bearer $U" | python3 -c "import sys,json;d=json.load(sys.stdin)['S'];print('coins left:',d['users'][0]['coins'],'| withdrawals:',len(d['wds']))"
