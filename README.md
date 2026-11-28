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
