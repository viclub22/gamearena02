# User ke liye APK + Admin ke liye website

Setup: **Users** Android app (APK) se chalayenge, **admin** apni website (`admin.aapki-site.com`) se.
APK ek WebView app hai jo aapki user site (`https://aapki-site.com`) ko kholti hai. Isliye site me koi badlav karoge to app me turant dikhega, har baar naya APK nahi banana padta.

## A. Admin website (pehle se ready)
Render me `ADMIN_HOST=admin.aapki-site.com` daalo (HOSTING steps me bataya tha). Admin login sirf us address par chalta hai.

## B. APK banana (GitHub par free, computer me Android Studio nahi chahiye)
Ye project (`android-app` folder aur `.github` folder) aapki GitHub repo me pehle se hona chahiye.

1. **APP_URL set karo:** GitHub repo > Settings > Secrets and variables > Actions > tab **Variables** > New repository variable
   - Name `APP_URL`, Value `https://aapki-site.com` (user wali site, admin wali nahi).
   - (Optional) `APP_NAME` = app ka naam (default GameArena).
2. **Signing key banao (sirf ek baar):** repo > Actions tab > **Make keystore** > Run workflow. 1 minute baad us run me neeche **Artifacts** me `keystore-info` download karo, zip kholo, `keystore-info.txt` me 3 cheezein hain.
3. Repo > Settings > Secrets and variables > Actions > tab **Secrets** > New repository secret, 3 baar:
   - `ANDROID_KEYSTORE_B64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (values txt file se copy karo).
   - **Ye `keystore-info.txt` kisi safe jagah (password manager) me rakho.** Har APK update isi key se sign hona zaroori hai. Key khoyi to purane users naya APK update nahi kar paayenge (unhe app uninstall karni padegi). Secrets ko GitHub dobara dikhata nahi.
   - Phir Actions me us run ka artifact delete kar do.
4. **APK build karo:** Actions > **Build APK** > Run workflow. 5-10 minute lagte hain. Khatam hone par run page par **Artifacts** me `GameArena-apk` download karo (zip ke andar `GameArena.apk`).
5. **Users ko do:** `GameArena.apk` ko repo ke `public` folder me upload karo (Add file > Upload files, commit). Render apne aap deploy karega, aur link ban jayega: `https://aapki-site.com/GameArena.apk`.
6. Render environment me `APP_ONLY=1` daalo. Tab browser se `aapki-site.com` kholne par "App download karo" ka page aayega, aur app me poori site chalegi. (Ye sirf ek suvidha hai, suraksha nahi: koi expert browser ko app jaisa dikha sakta hai. Asli suraksha server ke login aur token se hai.)

## User ke phone par install
- Link se APK download karo, kholo, "Is source se install ki permission" allow karo.
- Play Protect "unsafe app" ka warning dikha sakta hai kyunki app Play Store se nahi hai. "Install anyway" dabao.
- Sirf Android par chalega. iPhone ke liye APK nahi hota.

## Update kaise karein
- Website/server ka badlav: kuch nahi karna, app me apne aap aa jata hai.
- App ka naam, URL ya icon badalna ho: **Build APK** dobara chalao, naya `GameArena.apk` `public` me replace karo. Version number apne aap badhta hai.

## Dhyan rakhna
- Ye APK build workflow maine yahan chala kar nahi dekha (Android tools yahan nahi hain). Project ka config aur Android folder banna check kiya hai. Agar GitHub par build fail ho to us run ka error (log ka aakhri hissa) mujhe bhej dena, main theek kar dunga.
- Play Store par real-paise wale games ke liye bahut sakht niyam hain aur India ka 2025 ka gaming kanoon bhi hai. App ko Play Store par daalne ki umeed mat rakho, aur live karne se pehle kisi lawyer se zaroor poochho.
