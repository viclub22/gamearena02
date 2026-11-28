#!/bin/bash
# Usage: server chalu karke  ->  bash test/smoke.sh  (ADMIN_PASSWORD env me wahi do jo server me hai)
B=${BASE:-http://localhost:3111}/api
AP=${ADMIN_PASSWORD:-Adm1nPass99}
j(){ curl -s -X "$1" "$B$2" -H "Content-Type: application/json" ${3:+-H "Authorization: Bearer $3"} ${4:+-d "$4"}; echo; }
tk(){ python3 -c "import sys,json;print(json.load(sys.stdin)['token'])"; }
S(){ curl -s $B/state -H "Authorization: Bearer $1"; }
R=$RANDOM
reg(){ curl -s -X POST $B/register -H 'Content-Type: application/json' -d "{\"email\":\"$1$R@gmail.com\",\"password\":\"secret1\"}" | tk; }
U1=$(reg a); U2=$(reg b); U3=$(reg c)
AD=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"${ADMIN_EMAIL:-admin@gamearena.in}\",\"password\":\"$AP\"}" | tk)
j POST /admin/pms $AD '{"type":"upi","name":"UPI","detail":"shop@upi"}' >/dev/null
PM=$(S $AD | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['pms'][0]['id'])")
echo "--deposit (dup UTR block)"
UT=UTR$R
j POST /deposit $U1 "{\"amount\":100,\"mode\":\"upi\",\"method\":$PM,\"utr\":\"${UT}A\"}"
j POST /deposit $U2 "{\"amount\":100,\"mode\":\"upi\",\"method\":$PM,\"utr\":\"${UT}a\"}"
j POST /deposit $U2 "{\"amount\":100,\"mode\":\"upi\",\"method\":$PM,\"utr\":\"${UT}B\"}"
D1=$(S $AD | python3 -c "import sys,json;print([d['id'] for d in json.load(sys.stdin)['S']['deps'] if d['r'].endswith('A')][0])")
D2=$(S $AD | python3 -c "import sys,json;print([d['id'] for d in json.load(sys.stdin)['S']['deps'] if d['r'].endswith('B')][0])")
j POST /admin/deposits/$D1/approve $AD '{}'; j POST /admin/deposits/$D2/approve $AD '{}'; j POST /admin/deposits/$D1/approve $AD '{}'
echo "--contest 1v1, 3 rounds"
j POST /admin/contests $AD '{"game":"BGMI","mode":"1v1","fee":10,"prize":15,"time":"8pm","rounds":3}'
C=$(S $AD | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['contests'][0]['id'])")
j POST /join $U1 "{\"contestId\":$C,\"team\":\"A\",\"nm\":\"Ravi\",\"gid\":\"111\"}"
j POST /join $U2 "{\"contestId\":$C,\"team\":\"B\",\"nm\":\"Sam\",\"gid\":\"222\"}"
j POST /join $U1 "{\"contestId\":$C,\"team\":\"B\",\"nm\":\"Ravi\",\"gid\":\"111\"}"
echo "--room hidden before live / outsider"
S $U2 | python3 -c "import sys,json;c=json.load(sys.stdin)['S']['contests'][0];print('rid before live:',repr(c['rid']))"
j POST /admin/contests/$C/room $AD '{"rid":"R-77","rpw":"pw1"}'
S $U3 | python3 -c "import sys,json;c=json.load(sys.stdin)['S']['contests'][0];print('outsider sees rid:',repr(c['rid']))"
S $U1 | python3 -c "import sys,json;c=json.load(sys.stdin)['S']['contests'][0];print('member sees rid:',repr(c['rid']))"
echo "--user cannot decide result"
j POST /admin/contests/$C/round $U1 '{"team":"A"}'
echo "--rounds B, A, A -> A wins"
j POST /admin/contests/$C/round $AD '{"team":"B"}'; j POST /admin/contests/$C/round $AD '{"team":"A"}'; j POST /admin/contests/$C/round $AD '{"team":"A"}'
for U in $U1 $U2; do S $U | python3 -c "import sys,json;d=json.load(sys.stdin)['S'];c=d['contests'][0];print(c['st'],'win',c['win'],c['rw'],'coins',d['users'][0]['coins'])"; done
echo "--withdraw"
j POST /withdraw $U1 '{"amount":500,"mode":"upi","upi":"u@upi"}'; j POST /withdraw $U1 '{"amount":50,"mode":"upi","upi":"u@upi"}'
W=$(S $AD | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['wds'][0]['id'])")
j POST /admin/withdrawals/$W/approve $AD '{}'; j POST /admin/withdrawals/$W/approve $AD "{\"utr\":\"PAYUTR0001\",\"channel\":$PM}"; j POST /admin/withdrawals/$W/reject $AD '{}'
S $U1 | python3 -c "import sys,json;d=json.load(sys.stdin)['S'];print('user wd:',d['wds'][0]['st'],d['wds'][0]['utr'],'coins',d['users'][0]['coins'])"
echo "--cancel refunds"
j POST /admin/contests $AD '{"game":"PUBG","mode":"2v2","fee":20,"prize":60,"rounds":1}'
C2=$(S $AD | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['contests'][0]['id'])")
j POST /join $U2 "{\"contestId\":$C2,\"team\":\"A\",\"nm\":\"S\",\"gid\":\"1\"}"; j POST /admin/contests/$C2/cancel $AD '{}'
S $U2 | python3 -c "import sys,json;d=json.load(sys.stdin)['S'];print('coins',d['users'][0]['coins'],[t['t']+':'+str(t['a']) for t in d['tx']][:3])"
echo "--offer / promo validation"
j POST /admin/promo/offers $AD '{"t":"Welcome","code":"w50","bonus":50,"d":"x"}'
O=$(S $AD | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['offers'][0]['id'])")
j POST /claim/$O $U3 '{}'; j POST /claim/$O $U3 '{}'
j POST /admin/promo/banners $AD '{"t":"x","link":"javascript:alert(1)"}'
j POST /admin/promo/banners $AD '{"t":"x","img":"http://evil/x.png"}'
echo "--auth"
j GET /state; j POST /admin/pms $U1 '{"name":"x","detail":"y"}'
