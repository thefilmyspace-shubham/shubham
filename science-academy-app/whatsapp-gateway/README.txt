SCIENCE ACADEMY - WHATSAPP (free, from the academy's own number)
=================================================================

Ye program academy ke WhatsApp number se parents ko app ke messages bhejta hai:
absent / late, kal ka test, batch notice, fees reminder (aur results, agar Admin on kare).

ZAROORI
- Alag SIM / number use karein (academy ka main number nahi). Ye WhatsApp Web jaisa
  login hai; bahut zyada ya spam jaise messages par WhatsApp number band kar sakta hai.
- Parents se kahein ki is number ko "Science Academy" naam se save karein.
- Ye computer aur ye window hamesha chalu rahe (band hua to messages ruk jayenge,
  chalu hote hi baaki bhej dega; 20 ghante se purane messages nahi jaate).

PEHLI BAAR (Windows)
1. https://nodejs.org se "LTS" Node.js install karein (Next, Next, Finish).
2. Ye zip kisi folder mein Extract karein (jaise D:\science-academy-whatsapp).
3. start.bat par double click karein. Pehli baar 1-2 minute install hoga.
4. Window mein QR aayega (app mein Admin -> WhatsApp par bhi dikhega).
   Academy wale phone mein WhatsApp -> Linked devices -> Link a device -> QR scan karein.
5. "Connected as 91..." likha aaye to ho gaya. Window ko band na karein (minimize kar sakte hain).

COMPUTER RESTART KE BAAD APNE AAP CHALU
- Windows key + R -> shell:startup -> Enter. Is folder ki start.bat ka shortcut
  wahan paste kar dein.

CLOUD SERVER (pakka hal, 24 ghante, apne aap chalu)
- Ubuntu server par ye zip upload karein, phir:
    sudo apt-get install -y unzip
    unzip science-academy-whatsapp.zip
    cd science-academy-whatsapp
    sudo sh install-server.sh
- QR app mein dikhega: More -> WhatsApp. Server restart ho ya program ruk jaye,
  apne aap dobara chalu ho jata hai.
- Log dekhna:  sudo journalctl -u science-academy-whatsapp -f

JAGAH BADALNI HO (laptop -> server, ya ek server -> doosra)
- Ek waqt par SIRF EK jagah chalayein. Pehle purani jagah band karein
  (laptop par window band + startup shortcut delete).
- Nayi jagah chalu karke app mein naya QR scan karein. Phone mein
  Linked devices se purana "Science Academy" device hata dein.

SETTINGS (config.json)
- dailyLimit: ek din mein zyada se zyada kitne messages (default 250)
- minGapSeconds / maxGapSeconds: do messages ke beech ka gap
- autoReply: koi is number par message kare to ek baar ka jawab (khali "" = band)

Number badalna ho: "auth" folder delete karke start.bat dobara chalayein, naya QR aayega.
