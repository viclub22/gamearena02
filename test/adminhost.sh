#!/bin/bash
# Server ko ADMIN_HOST=admin.example.com ke saath chalao. Host header se dono address simulate hote hain.
B=${BASE:-http://localhost:3111}/api; AP=${ADMIN_PASSWORD:-Adm1nPass99}; UH=users.example.com; AH=admin.example.com; R=$RANDOM
c(){ curl -s -X "$1" "$B$2" -H "Host: $3" -H 'Content-Type: application/json' ${4:+-H "Authorization: Bearer $4"} ${5:+-d "$5"}; echo; }
t(){ python3 -c "import sys,json;print(json.load(sys.stdin).get('token',''))"; }
echo "config user-host / admin-host:"; c GET /config $UH; c GET /config $AH
echo "admin login on USER host (must fail):"; c POST /login $UH "" "{\"email\":\"admin@gamearena.in\",\"password\":\"$AP\"}"
echo "register on ADMIN host (must fail):"; c POST /register $AH "" "{\"email\":\"z$R@gmail.com\",\"password\":\"secret1\"}"
UT=$(curl -s -X POST $B/register -H "Host: $UH" -H 'Content-Type: application/json' -d "{\"email\":\"z$R@gmail.com\",\"password\":\"secret1\"}" | t); echo "user registered on user host: ${UT:+yes}"
echo "user login on ADMIN host (must fail):"; c POST /login $AH "" "{\"email\":\"z$R@gmail.com\",\"password\":\"secret1\"}"
AT=$(curl -s -X POST $B/login -H "Host: $AH" -H 'Content-Type: application/json' -d "{\"email\":\"admin@gamearena.in\",\"password\":\"$AP\"}" | t); echo "admin login on admin host: ${AT:+yes}"
echo "admin token on USER host (must fail):"; c GET /state $UH $AT | cut -c1-80
echo "admin token on admin host:"; c GET /state $AH $AT | cut -c1-40
echo "user token on ADMIN host (must fail):"; c GET /state $AH $UT | cut -c1-80
echo "user token on user host:"; c GET /state $UH $UT | cut -c1-40
