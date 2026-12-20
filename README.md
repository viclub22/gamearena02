# GameArena - Team Contest Platform (real backend)

Node.js + Express + SQLite. Frontend (`public/index.html`) isi server se chalta hai, to ek hi deploy me user panel aur admin panel dono mil jaate hain.

## Local me chalana
```bash
npm install
JWT_SECRET="kam-se-kam-24-characters-ka-secret" ADMIN_PASSWORD="mazboot-pass-123" npm start
# browser: http://localhost:3000
```
Admin login: `ADMIN_EMAIL` (default admin@gamearena.in) aur jo `ADMIN_PASSWORD` aapne diya. Admin sirf ek hai aur register nahi ho sakta. Password badalna ho to env badlo aur server restart karo.

Test: server chalu rakh kar `ADMIN_PASSWORD=... bash test/smoke.sh` (poora flow check karta hai).

## Free SQL database: Turso
Data **Turso** (libSQL, SQLite jaisa SQL) me save hota hai, isliye Render ke free plan par bhi restart ya naye deploy par users aur coins nahi mitte.
1. turso.tech par GitHub se sign up karo (free, card nahi chahiye). Free plan me 5 GB storage, 500 million rows read aur 10 million rows written per month milte hain (limits badal sakti hain, pricing page dekh lena).
2. **Create database** dabao, naam `gamearena`, region **Mumbai** ya **Singapore** chuno.
3. Database kholo: **URL** (`libsql://...turso.io`) copy karo. Phir **Generate token** (read & write) dabao aur token copy karo.
4. Hosting ke Environment Variables me daalo: `DATABASE_URL` (URL) aur `DATABASE_TOKEN` (token). `DB_FILE` mat daalo.
5. Deploy karo. Pehli baar tables apne aap ban jaate hain. Admin account `ADMIN_EMAIL` + `ADMIN_PASSWORD` se banta hai.
6. Token kisi ko mat dikhana. Turso me 1 din ka point-in-time restore milta hai, aur `npm run backup` poora data JSON me nikalta hai (DATABASE_URL aur DATABASE_TOKEN set karke chalao).
Local testing ke liye `DATABASE_URL` na do, tab `data.db` file me chalta hai.

## Internet par daalna (Render / Railway / VPS)
1. Ye folder GitHub par daalo (`node_modules` aur `.env` mat daalna).
2. Render: New Web Service, Build `npm install`, Start `npm start`, plan Free (data Turso me hai).
3. Environment variables: `JWT_SECRET`, `ADMIN_PASSWORD`, `ADMIN_EMAIL`, `DATABASE_URL`, `DATABASE_TOKEN`, `NODE_VERSION=20`.
4. HTTPS hosting khud deti hai. Bina HTTPS ke mat chalana.
5. Free Render plan 15 minute khali rehne par so jaata hai (pehla page 30-60 second le sakta hai), par data safe rehta hai.

## Kya kya hai
- Gmail + password register/login (passwords bcrypt se hash, login token 7 din ka), login par rate limit.
- Coins server par hi calculate hote hain: join fee, prize, refund, deposit, withdrawal, offer bonus sab database transaction me, balance kabhi minus nahi ho sakta.
- Deposit UTR ek hi baar use ho sakta hai (capital/small letter ka fark nahi). Admin approve kare tabhi coins jude.
- Withdrawal approve karte time admin ko payment UTR dalna padta hai; reject par coins wapas.
- Contest: pending -> live -> finished, rounds admin ke control me, round ka winner sirf admin dalta hai, aakhri round par zyada rounds jeetne wali team ko prize members me barabar baant diya jaata hai (bacha hua chhota hissa nahi baanta, jaise 10 coins 4 members me 2-2 coins).
- Room ID/Password sirf us contest ke joined users ko, aur sirf live hone par dikhta hai.
- Admin: contests, users + history, deposits, withdrawals, payment methods, banners/popups/offers (images ke saath).

## Naye features
- **Forgot password:** "Password bhool gaye?" se Gmail par 30 minute ka reset link jaata hai. **Gmail verify:** `REQUIRE_EMAIL_VERIFY=1` karo to register ke baad link verify kiye bina login nahi hota. Dono ke liye SMTP settings chahiye (`.env.example` dekho). Bina SMTP ke ye band rehte hain aur baaki app normal chalta hai.
- **Account tab:** user apna password badal sakta hai.
- **Admin Audit tab:** admin ke har kaam (contest, round, winner, deposit/withdrawal approve, block, offer...) ka log.
- **Undo last round:** live contest me galat round hata sakte ho (match khatam hone ke baad nahi, kyunki prize baant chuka hota hai).
- **Block / Unblock user:** user ki history page par button. Blocked user login ya kuch bhi nahi kar sakta.
- **Backup:** `npm run backup` se poora database JSON me `backups/` me aata hai (Turso ya local, dono se).
- **Docker / Render:** `Dockerfile` aur `render.yaml` diye hain.
- Test scripts: `test/smoke.sh` (poora flow) aur `test/extras.sh` (email, block, undo, audit; server `EMAIL_MODE=console REQUIRE_EMAIL_VERIFY=1` ke saath).

- Contests page ke upar active **banners apne aap scroll** hote rehte hain (har 4 second me agla). User haath se chhoone ya swipe karne par 8 second ruk jata hai.

## Activity aur Traffic (admin)
- **Activity tab:** users ki activity ek jagah (time ke hisaab se): register, login, galat password (login fail), contest join, match chhoda, deposit/withdrawal request, support ticket, password badla. Har event ke saath **IP aur device** (jaise "Android • Chrome", "App (Android)") dikhta hai. Filter aur date range hai. Ek hi IP se 3 ya zyada accounts register/login hon to upar **warning** aati hai (jaanch ka sanket, galat bhi ho sakta hai). Kisi user ki "History dekho" me us user ki login/IP activity alag se dikhti hai. Events 180 din baad apne aap hat jaate hain.
- **Traffic tab:** website par kitne visitors aaye (aaj, 7/30/90 din), din-wise visitors aur page views, kaun si screen kitni dekhi gayi (login, register, contests, matches, wallet, support, app download button), aur device (Android/iPhone/Windows/App). Visitor sirf ek anjaan random ID hai (naam ya IP save nahi hota). Admin/agent ki visits ginti me nahi aati. 90 din baad purana data hat jaata hai.
- Agar Cloudflare site ke aage laga hai to asli IP ke liye Render me `TRUST_CF=1` daalo.
- Privacy: IP aur device record karte ho to apni site par privacy policy me ye likho (DPDP Act ke liye lawyer se poochho).
- Test: `bash test/activity.sh`.

## Website par "App download" option
Jab `public/GameArena.apk` file repo me ho (ya `APK_URL` https link set ho), user website ke upar ek bar dikhta hai: "Hamari Android app download karo" + **Download** button (login page par bhi aur login ke baad bhi). Ye bar iPhone par, app ke andar, aur admin address par nahi dikhta. User ✕ dabakar band kar sakta hai (us session ke liye). APK file na ho to bar nahi dikhta.

## Deposit approve karte time coins khud tay karna
Admin ke **Deposits** page par har pending request me "Kitne coins add karne hain" ka box hai (shuru me user ne jo amount bheja wahi bhara hota hai). Admin chahe to amount badal sakta hai (jaise user ne 500 likha par 450 hi bheje). Amount request se alag ho to **note (wajah) likhna zaroori** hai. Jo amount add hua wahi user ki history, dashboard aur channel hisab me ginta hai, aur admin ko "request 500 → credit 450" aur note dikhta hai. Test: `bash test/depapprove.sh`.

## Deposit limit (admin set karta hai)
Admin ke **Payment Methods** page ke upar **Deposit limit** card hai: minimum deposit, ek baar me maximum, aur roz ka maximum per user (pichle 24 ghante ka hisaab, reject hui request ginti me nahi aati). 0 ka matlab koi limit nahi (minimum kam se kam 1). Users ko Wallet me deposit box ke upar limit likhi dikhti hai, aur server par bhi lagu hoti hai. Test: `bash test/limits.sh`.

## FREE_MODE (free e-sports community, bina deposit/fee/coins)
Environment me `FREE_MODE=1` daalne par platform free e-sports community ban jaata hai:
- Deposit, withdrawal, payment methods, offers aur coins **band** (server par bhi 403 deta hai, sirf chhupa nahi hai).
- Contest ki **entry fee hamesha 0**; users bina paise ke join karte hain. Wallet aur Offers tab nahi dikhte.
- Match jeetne par app me **koi coins credit nahi hote**. Winner record hota hai; "Sponsor prize" (agar ho) admin/sponsor alag se deta hai, app ke bahar.
- Support bot me paise wali categories aur FAQ nahi aate; free wale jawab aate hain.
- `FREE_MODE` na do to purana paid version chalta hai. Dhyan: kaun sa version kanoonan sahi hai, ye lawyer se tay karwao.
- Test: `FREE_MODE=1` ke saath server chalao aur `bash test/freemode.sh`.

## Contest aur Matches (apne aap matchmaking)
- **Admin contest sirf ek baar banata hai** (game, mode 1v1/2v2/4v4, fee, prize, rounds). Wo sabhi users ko dikhta rehta hai.
- **User join karta hai** (apna game name aur ID daalkar). System khud user ko ek **Match** me daalta hai aur team (A/B) deta hai. Match poora bharte hi naya match shuru ho jaata hai. Jaise 1v1 me 10 users join karein to 5 matches ban jaate hain, har match ki apni **Match ID**.
- **Agent/admin ko matches dikhte hain** (Pending: players ka wait ya poora bhar gaya, Live, Finished), har match par **Match #ID** likha hota hai. Jis match ka score hai usi me Room ID/Password, players ko ✅ mark, round winner aur match winner dala jata hai.
- Room ID tabhi de sakte ho jab match poora bhar jaaye (1v1 me 2, 2v2 me 4, 4v4 me 8 players).
- User match shuru hone se pehle **Match chhod sakta hai** (fee wapas). Ek contest me ek user ek waqt me ek hi match me rehta hai; match khatam hone ke baad dobara join kar sakta hai.
- Admin contest ko **Band karo** kar sakta hai (naye users join nahi kar payenge, chalte matches khatam hote hain) aur dobara chalu kar sakta hai. Galat/adhoora match ko admin **Cancel** kar sakta hai (sabki fee wapas).
- Purane database ke contests apne aap Matches me badal jaate hain (data nahi mitta).
- Test: `bash test/matchmaking.sh`.

## Agents (staff)
Admin ke **Agents** tab me admin agent banata hai: **Agent ID aur password admin khud deta hai** (ID jaise `agent01`, a-z, 0-9, `_ . -`). Agent usi login page se (ya `admin.` address se, agar `ADMIN_HOST` laga hai) login karta hai aur use **Agent Panel** milta hai.
- **Contest, fee, prize aur rounds sirf admin banata hai.** Agent ko Pending / Live / Finished **matches** dikhte hain, har ek par Match ID likha hota hai (kaam usi Match ID par hota hai).
- **Agent kya karta hai:** match me **Room ID aur Password** deta hai (isse contest LIVE hota hai), jo players game room me add ho gaye unhe **✅ mark** karta hai (user ko My Matches me apne naam ke saath ✅ dikhta hai), **round ka winner / score** dalta hai, galat round undo karta hai, aur match ka winner declare karta hai (prize coins turant winning team ko jaate hain).
- **Agent kya nahi kar sakta:** contest banana, fee/prize/rounds badalna, contest cancel, deposit/withdrawal, payment methods, users ki list ya Gmail, banners/offers, support, naye agent banana. Agent ko players ke naam aur game ID dikhte hain, Gmail nahi.
- Admin agent ka password badal sakta hai (purana login turant band) ya use block kar sakta hai.
- Admin ke **Audit** tab me har kaam ke saath likha aata hai ki kisne kiya (`admin` ya `agent:agent01`). Password audit me kabhi save nahi hota.
- Dhyan: winner declare hone par prize payout hota hai, isliye agent par bharosa wale ko hi do. Test: `bash test/agents.sh`.

## Payments: UPI, QR, Account details + channel hisab
- **Admin > Payment Methods:** admin UPI ID (QR apne aap banta hai) ya Bank account (naam, account no, IFSC, bank) add karta hai. Method ko "Band karo" se hata sakte ho (delete nahi, taaki purana hisab na bigde).
- **User deposit me 3 option:** UPI ID, QR Code, Account Details. User jis par chahe payment kare, phir Amount aur UTR daalkar request bhejta hai (ek UTR sirf ek baar). Copy ke buttons bhi hain.
- **User withdrawal me 2 option:** UPI ID ya Account Details (naam, account no, IFSC, bank). Format check hota hai.
- **Channel system:** har payment method ek channel hai. Deposit us channel me ginta hai jis par user ne payment kiya. Withdrawal approve karte time admin batata hai kis channel se pay kiya + Payment UTR.
- **Admin > Channels / Hisab:** har channel ka deposit aaya, withdrawal diya, net, pending, aur poora statement (date range ke saath).
- **Admin Dashboard:** Total Users, Total Deposit, Total Withdrawal, Net, Pending, users ke wallet me coins, aur **date wise hisab** table. Aaj / 7 din / 30 din / Sab ya apni date range. Hisab approve hone ki date se hota hai.
- Test: `bash test/payments.sh`. (QR ke liye `public/qrcode.js` hai, qrcode-generator library, MIT license.)

## Customer support (bot + ticket)
User ke **Support** tab me bot pehle khud jawab deta hai: user apna sawal likhta hai ya aam sawal chunta hai, bot keywords se FAQ dhoondhkar turant jawab dikhata hai (room ID kahan milega, deposit/withdrawal kaise, password, prize, refund, offers...).
Sirf wahi issue admin tak jaate hain jo bot hal nahi kar sakta: **Deposit pending / coins nahi jude, Withdrawal nahi mila, Match ya result ka issue, Kuch aur**. Sawal me "pending", "nahi mila" jaise shabd hon to bot seedha admin ko bhejne wala form khol deta hai. Form me bot user ke last deposit / withdrawal / match ka record apne aap dikhata hai aur ticket me bhi jod deta hai, taaki admin ko poocha-poochi na karni pade.
Admin ke **Support** tab me tickets aate hain (reply chahiye wale upar), aur **Bot FAQ** tab me admin naye sawal-jawab-keywords jod, band ya delete kar sakta hai. Ek user ke 5 se zyada khule ticket nahi. Test: `bash test/support.sh`.

## Admin ko alag address par rakhna
Ek hi server aur ek hi database, bas do address: `aapki-site.com` (users) aur `admin.aapki-site.com` (admin).
1. Hosting me dono domain/subdomain ko **isi ek service** par jodo (Render: Settings > Custom Domains).
2. Environment variable: `ADMIN_HOST=admin.aapki-site.com`
3. Ab admin ka login sirf admin address par chalta hai (users wale address par admin ka sahi password bhi "galat" dikhata hai), admin address par register band hai aur wahan user login nahi karte. Admin ka token users wale address par kaam nahi karta (aur ulta).
4. Extra suraksha ke liye Cloudflare ya hosting firewall se admin address ko sirf apne IP ya VPN tak limit karo.
Test: `ADMIN_HOST=admin.example.com` ke saath server chalao aur `bash test/adminhost.sh`.

## User APK + admin website
Poori guide `APK-GUIDE.md` me hai: users Android app se, admin website se. APK GitHub Actions se free me banta hai.

## Jaan-boojh kar nahi banaya
- **Razorpay/UPI se automatic deposit:** Razorpay jaise gateways aise gaming platforms ko service nahi dete jahan deposit karke paisa jeeta jaata hai, aur India ka 2025 ka kanoon banks aur payment companies ko aise transactions se rokta hai. Isliye deposit manual UTR wala hi rakha hai.
- **Game ka score apne aap:** Free Fire/BGMI/PUBG koi API nahi dete, isliye result admin hi dalta hai.

## Zaroori cheezein jo abhi nahi hain
- **Kanoon:** India ke Online Gaming Act 2025 ke hisaab se deposit/entry fee ke saath paisa jeetne wale games par pabandi lag chuki hai. Live karne se pehle kisi lawyer se zaroor poochho.
- Game ke andar ka score app apne aap nahi le sakta (Free Fire/BGMI/PUBG koi API nahi dete), isliye result admin dalta hai.
- KYC (age aur identity check) nahi hai. Asli paise ke saath chalane par ye zaroori hoga.
- Turso free limit (500 million rows read per month) kam-se-kam kuch sau active users tak theek hai. Bahut users aane par Turso ka $4.99 plan ya app me caching chahiye hogi.
