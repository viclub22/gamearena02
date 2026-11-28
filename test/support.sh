#!/bin/bash
B=${BASE:-http://localhost:3111}/api; AP=${ADMIN_PASSWORD:-Adm1nPass99}; R=$RANDOM
J(){ curl -s -X "$1" "$B$2" -H 'Content-Type: application/json' ${3:+-H "Authorization: Bearer $3"} ${4:+-d "$4"}; echo; }
tk(){ python3 -c "import sys,json;print(json.load(sys.stdin)['token'])"; }
reg(){ curl -s -X POST $B/register -H 'Content-Type: application/json' -d "{\"email\":\"$1$R@gmail.com\",\"password\":\"secret1\"}" | tk; }
U1=$(reg s1); U2=$(reg s2)
AD=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"admin@gamearena.in\",\"password\":\"$AP\"}" | tk)
echo "--bad category / empty msg"; J POST /tickets $U1 '{"cat":"Account / Login","message":"x"}'; J POST /tickets $U1 '{"cat":"Deposit pending","message":"  "}'
echo "--create"; J POST /tickets $U1 '{"cat":"Deposit pending","message":"Mera deposit approve nahi hua, UTR 123456"}'
T=$(curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['tickets'][0]['id'])")
echo "--user sees bot msg:"; curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;t=json.load(sys.stdin)['S']['tickets'][0];print(t['st'],[m['s'] for m in t['msgs']],'email hidden:','e' not in t)"
echo "--other user cannot reply/see"; J POST /tickets/$T/reply $U2 '{"text":"hi"}'; curl -s $B/state -H "Authorization: Bearer $U2" | python3 -c "import sys,json;print('u2 tickets:',len(json.load(sys.stdin)['S']['tickets']))"
echo "--user cannot use admin api"; J POST /admin/tickets/$T/reply $U1 '{"text":"x"}'
echo "--admin sees"; curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;t=json.load(sys.stdin)['S']['tickets'][0];print(t['st'],t['e'].startswith('s1'),len(t['msgs']))"
echo "--admin reply"; J POST /admin/tickets/$T/reply $AD '{"text":"Check kar liya, approve ho gaya."}'
curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;t=json.load(sys.stdin)['S']['tickets'][0];print(t['st'],'unread',t['uu'],[m['s'] for m in t['msgs']])"
J POST /tickets/read-all $U1 '{}'; curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;print('unread after read:',json.load(sys.stdin)['S']['tickets'][0]['uu'])"
echo "--user reply reopens"; J POST /tickets/$T/reply $U1 '{"text":"Shukriya"}'; curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['tickets'][0]['st'])"
echo "--close then reply"; J POST /admin/tickets/$T/close $AD '{}'; J POST /tickets/$T/reply $U1 '{"text":"x"}'; J POST /admin/tickets/$T/reply $AD '{"text":"x"}'
echo "--5 open ticket limit"; for i in 1 2 3 4 5 6; do J POST /tickets $U2 '{"cat":"Other","message":"issue '$i'"}' | cut -c1-110; done
echo "--audit (no read-all noise):"; curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;[print(a['action']) for a in json.load(sys.stdin)['S']['audit'][:3]]"
echo "--bot FAQ"
curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;d=json.load(sys.stdin)['S'];print('user faq count:',len(d['faq']))"
echo "bot note on deposit ticket:"; curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;t=[x for x in json.load(sys.stdin)['S']['tickets'] if x['cat']=='Deposit pending'][0];print([m['t'] for m in t['msgs'] if m['s']=='bot'][0])"
J POST /admin/faq $U1 '{"q":"x","kw":"x","a":"x"}'
J POST /admin/faq $AD '{"q":"Test sawal?","kw":"testword, xyz","a":"Test jawab"}'
F=$(curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print([f['id'] for f in json.load(sys.stdin)['S']['faq'] if f['q']=='Test sawal?'][0])")
J POST /admin/faq/$F/toggle $AD '{}'; curl -s $B/state -H "Authorization: Bearer $U1" | python3 -c "import sys,json;print('hidden when off:', 'Test sawal?' not in [f['q'] for f in json.load(sys.stdin)['S']['faq']])"
J DELETE /admin/faq/$F $AD ''
