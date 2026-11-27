# StreamPlayer

## ממשק ניהול
לאחר פרסום GitHub Pages:
- נגן: https://shalev7948.github.io/StreamPlayer/
- ניהול ספרייה: https://shalev7948.github.io/StreamPlayer/admin.html

במסך הניהול יש להזין GitHub Personal Access Token עם הרשאת Contents (Read and write) למאגר הזה. המפתח נשמר בזיכרון הלשונית בלבד. ממשק הניהול מעדכן את `data/catalog.json` ומעלה קובצי וידאו ל־GitHub Release בשם `streamplayer-videos`.

כל קובץ חייב להיות קטן מ־2 GiB. קובצי ה־Release ציבוריים. העלאה ישירה מהדפדפן תלויה בכך ש־GitHub יאשר את בקשת ה־CORS אל uploads.github.com; יש לבצע בדיקת העלאה ראשונה בדפדפן.

## תוסף Stremio
קובץ המקור של Cloudflare Worker נמצא ב־`stremio-worker.js`. יש לפרוס אותו כ־Cloudflare Worker, ואז להוסיף ל־Stremio את כתובת ה־Worker בתוספת `/manifest.json`.
ה־Worker קורא את הקטלוג הציבורי מ־`data/catalog.json` ב־GitHub. הוא אינו זקוק למפתח GitHub.
