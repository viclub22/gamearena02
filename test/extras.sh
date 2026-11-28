#!/bin/bash
# Server ko EMAIL_MODE=console REQUIRE_EMAIL_VERIFY=1 ke saath chalao aur log file /tmp/server.log me rakho
B=${BASE:-http://localhost:3111}/api; LOG=${LOG:-/tmp/server.log}
AP=${ADMIN_PASSWORD:-Adm1nPass99}; R=$RANDOM; E=x$R@gmail.com
J(){ curl -s -X "$1" "$B$2" -H 'Content-Type: application/json' ${3:+-H "Authorization: Bearer $3"} ${4:+-d "$4"}; echo; }
tok(){ grep "to=$E" $LOG | grep "$1" | tail -1 | sed "s/.*$1=//"; }
echo "--register (verify required)"; J POST /register "" "{\"email\":\"$E\",\"password\":\"secret1\"}"
echo "--login before verify"; J POST /login "" "{\"email\":\"$E\",\"password\":\"secret1\"}"
VT=$(tok '#verify'); echo "--verify with bad token"; J POST /verify "" '{"token":"nope"}'
echo "--verify"; J POST /verify "" "{\"token\":\"$VT\"}"
echo "--login after verify"; U=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"$E\",\"password\":\"secret1\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])"); echo got-token
echo "--forgot + reset"; J POST /forgot "" "{\"email\":\"$E\"}"; J POST /forgot "" '{"email":"nobody@gmail.com"}'
RT=$(tok '#reset'); J POST /reset "" "{\"token\":\"$RT\",\"password\":\"newpass9\"}"; echo "reuse token:"; J POST /reset "" "{\"token\":\"$RT\",\"password\":\"another1\"}"
J POST /login "" "{\"email\":\"$E\",\"password\":\"secret1\"}"
U=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"$E\",\"password\":\"newpass9\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])"); echo new-pass-login-ok
echo "--change password"; J POST /change-password $U '{"old":"wrong","password":"abcdef1"}'; J POST /change-password $U '{"old":"newpass9","password":"abcdef1"}'
AD=$(curl -s -X POST $B/login -H 'Content-Type: application/json' -d "{\"email\":\"admin@gamearena.in\",\"password\":\"$AP\"}" | python3 -c "import sys,json;print(json.load(sys.stdin)['token'])")
J POST /change-password $AD '{"old":"x","password":"abcdef1"}'
echo "--block / unblock"
UID_=$(curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print([u['id'] for u in json.load(sys.stdin)['S']['users'] if u['e']=='$E'][0])")
J POST /admin/users/$UID_/block $AD '{"blocked":true}'
echo "blocked user api:"; J GET /state $U
echo "blocked login:"; J POST /login "" "{\"email\":\"$E\",\"password\":\"abcdef1\"}"
J POST /admin/users/$UID_/block $AD '{"blocked":false}'; J GET /state $U | cut -c1-40
echo "--undo last round"
J POST /admin/contests $AD '{"game":"Free Fire","mode":"1v1","fee":0,"prize":10,"rounds":3}'
C=$(curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;print(json.load(sys.stdin)['S']['contests'][0]['id'])")
J POST /admin/pms $AD '{"name":"UPI","detail":"x@upi"}' >/dev/null
J POST /join $U "{\"contestId\":$C,\"team\":\"A\",\"nm\":\"x\",\"gid\":\"1\"}"
J POST /admin/contests/$C/room $AD '{"rid":"r","rpw":"p"}'; J POST /admin/contests/$C/round $AD '{"team":"A"}'
J POST /admin/contests/$C/undo $AD '{}'; J POST /admin/contests/$C/undo $AD '{}'
echo "--audit (last 4)"; curl -s $B/state -H "Authorization: Bearer $AD" | python3 -c "import sys,json;[print(a['action'],a['detail']) for a in json.load(sys.stdin)['S']['audit'][:4]]"
