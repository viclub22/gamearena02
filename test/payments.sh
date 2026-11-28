#!/bin/bash
B=${BASE:-http://localhost:3111}/api; AP=${ADMIN_PASSWORD:-Adm1nPass99}; R=$RANDOM
J(){ curl -s -X "$1" "$B$2" -H 'Content-Type: application/json' ${3:+-H "Authorization: Bearer $3"} ${4:+-d "$4"}; echo; }
tk(){ python3 -c "import sys,json;print(json.load(sys.stdin)['token'])"; }
S(){ curl -s $B/state -H "Authorization: Bearer $1"; }
U=$(curl -s -X POST $B/register -H 'Content-Type: application/json' -d "{\"email\":\"pay$R@gmail.com\",\"password\":\"secret1\"}" | tk)
AD=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"admin@gamearena.in\",\"password\":\"$AP\"}" | tk)
echo "--admin payment methods (validation)"
J POST /admin/pms $AD '{"type":"upi","name":"PhonePe","detail":"not an upi"}'
J POST /admin/pms $AD '{"type":"upi","name":"PhonePe","detail":"shop'$R'@ybl","holder":"Shop Ram"}'
J POST /admin/pms $AD '{"type":"bank","name":"SBI","holder":"Ram Kumar","acc":"12ab","ifsc":"SBIN0001234","bank":"SBI"}'
J POST /admin/pms $AD '{"type":"bank","name":"SBI","holder":"Ram Kumar","acc":"123456789012","ifsc":"sbin0001234x","bank":"SBI"}'
J POST /admin/pms $AD '{"type":"bank","name":"SBI","holder":"Ram Kumar","acc":"123456789012","ifsc":"sbin0001234","bank":"State Bank of India"}'
read UPM BPM <<< $(S $AD | python3 -c "import sys,json;p=json.load(sys.stdin)['S']['pms'];print([x['id'] for x in p if x['type']=='upi'][-1],[x['id'] for x in p if x['type']=='bank'][-1])")
echo "ids upi=$UPM bank=$BPM"
echo "--deposit modes"
J POST /deposit $U "{\"amount\":50,\"mode\":\"bank\",\"method\":$UPM,\"utr\":\"UTRP${R}A\"}"
J POST /deposit $U "{\"amount\":50,\"mode\":\"qr\",\"method\":$BPM,\"utr\":\"UTRP${R}B\"}"
J POST /deposit $U "{\"amount\":50,\"mode\":\"cash\",\"method\":$BPM,\"utr\":\"UTRP${R}C\"}"
J POST /deposit $U "{\"amount\":100,\"mode\":\"qr\",\"method\":$UPM,\"utr\":\"UTRP${R}D\"}"
J POST /deposit $U "{\"amount\":200,\"mode\":\"bank\",\"method\":$BPM,\"utr\":\"UTRP${R}E\"}"
echo "--disable a channel -> user cannot use / not shown"
J POST /admin/pms/$UPM/toggle $AD '{}'
J POST /deposit $U "{\"amount\":50,\"mode\":\"upi\",\"method\":$UPM,\"utr\":\"UTRP${R}F\"}"
S $U | python3 -c "import sys,json;print('user sees methods:',[p['name'] for p in json.load(sys.stdin)['S']['pms']])"
J POST /admin/pms/$UPM/toggle $AD '{}'
echo "--approve deposits"
for D in $(S $AD | python3 -c "import sys,json;[print(d['id']) for d in json.load(sys.stdin)['S']['deps'] if d['e'].startswith('pay$R')]"); do J POST /admin/deposits/$D/approve $AD '{}' >/dev/null; done
S $AD | python3 -c "import sys,json;[print(d['m'],d['mode'],d['mid'],d['a'],d['st'],'done' if d['done'] else 'NOT-DONE') for d in json.load(sys.stdin)['S']['deps'] if d['e'].startswith('pay$R')]"
echo "--withdrawal validations"
J POST /withdraw $U '{"amount":10,"mode":"upi","upi":"bad id"}'
J POST /withdraw $U '{"amount":10,"mode":"bank","holder":"Ram","acc":"12","ifsc":"SBIN0001234","bank":"SBI"}'
J POST /withdraw $U '{"amount":10,"mode":"bank","holder":"Ram","acc":"123456789","ifsc":"BAD","bank":"SBI"}'
J POST /withdraw $U '{"amount":40,"mode":"bank","holder":"Ram Kumar","acc":"123456789","ifsc":"sbin0001234","bank":"State Bank"}'
J POST /withdraw $U '{"amount":30,"mode":"upi","upi":"ram@oksbi"}'
echo "--approve needs channel"
for W in $(S $AD | python3 -c "import sys,json;[print(w['id']) for w in json.load(sys.stdin)['S']['wds'] if w['e'].startswith('pay$R')]"); do
 J POST /admin/withdrawals/$W/approve $AD '{"utr":"PAYREF'$W'"}'; J POST /admin/withdrawals/$W/approve $AD "{\"utr\":\"PAYREF$W\",\"channel\":$BPM}"; done
S $AD | python3 -c "import sys,json;[print(w['mode'],w['d'][:40],w['st'],w['utr'],'ch',w['channel']) for w in json.load(sys.stdin)['S']['wds'] if w['e'].startswith('pay$R')]"
S $U | python3 -c "import sys,json;d=json.load(sys.stdin)['S'];print('user coins',d['users'][0]['coins'])"
