package com.streamplayer.uploader;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.graphics.Color;
import android.graphics.Typeface;
import android.text.InputType;
import org.json.JSONObject;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final int PICK_FILE = 41;
    private static final String API = "https://api.github.com/repos/shalev7948/StreamPlayer";
    private static final String TAG = "streamplayer-videos";
    private EditText tokenField;
    private TextView fileLabel, status, link;
    private Button chooseButton, uploadButton;
    private ProgressBar progress;
    private Uri selectedUri;
    private String selectedName = "";
    private long selectedSize = -1;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(10,12,20));
        getWindow().setNavigationBarColor(Color.rgb(10,12,20));
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(22), dp(28), dp(22), dp(24));
        root.setBackgroundColor(Color.rgb(10,12,20));

        TextView title = new TextView(this);
        title.setText("StreamPlayer Uploader");
        title.setTextColor(Color.WHITE);
        title.setTextSize(25);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        root.addView(title);

        TextView intro = text("העלאת סרטונים ישירות ל־GitHub Releases", 15, 0xffb9bfd2);
        root.addView(intro);

        TextView tokenLabel = text("GitHub Fine-grained token", 14, Color.WHITE);
        tokenLabel.setPadding(0, dp(24), 0, dp(7));
        root.addView(tokenLabel);
        tokenField = new EditText(this);
        tokenField.setSingleLine(true);
        tokenField.setTextColor(Color.WHITE);
        tokenField.setHintTextColor(0xff858b9d);
        tokenField.setHint("github_pat_…");
        tokenField.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        tokenField.setPadding(dp(13), dp(10), dp(13), dp(10));
        tokenField.setBackgroundColor(0xff202638);
        root.addView(tokenField, new LinearLayout.LayoutParams(-1, dp(52)));

        chooseButton = button("בחירת קובץ וידאו");
        LinearLayout.LayoutParams chooseParams = new LinearLayout.LayoutParams(-1, dp(52));
        chooseParams.topMargin = dp(18);
        root.addView(chooseButton, chooseParams);
        fileLabel = text("עדיין לא נבחר קובץ", 13, 0xffb9bfd2);
        root.addView(fileLabel);

        uploadButton = button("העלה ל־GitHub Releases");
        LinearLayout.LayoutParams uploadParams = new LinearLayout.LayoutParams(-1, dp(52));
        uploadParams.topMargin = dp(12);
        root.addView(uploadButton, uploadParams);

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgress(0);
        LinearLayout.LayoutParams pp = new LinearLayout.LayoutParams(-1, dp(8));
        pp.topMargin = dp(20);
        root.addView(progress, pp);

        status = text("מוכן להעלאה.", 13, 0xffc4cbe0);
        status.setPadding(0, dp(12), 0, dp(8));
        root.addView(status);
        link = text("", 12, 0xffaebfff);
        root.addView(link);

        TextView note = text("נדרש Token עם הרשאת Contents: Read and write במאגר shalev7948/StreamPlayer. המפתח משמש בזיכרון האפליקציה בלבד ואינו נשמר. אל תשתף אותו. הקובץ מועלה ישירות ל־GitHub; השאר את האפליקציה פתוחה ואת החיבור יציב.", 12, 0xff858b9d);
        note.setPadding(0, dp(24), 0, 0);
        root.addView(note);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(root);
        setContentView(scroll);

        chooseButton.setOnClickListener(v -> pickFile());
        uploadButton.setOnClickListener(v -> startUpload());
    }

    private TextView text(String value, int size, int color) {
        TextView t = new TextView(this);
        t.setText(value); t.setTextSize(size); t.setTextColor(color);
        t.setPadding(0, dp(8), 0, dp(8));
        return t;
    }
    private Button button(String value) {
        Button b = new Button(this);
        b.setText(value); b.setAllCaps(false); b.setTextSize(15);
        return b;
    }
    private int dp(int v) { return (int)(v * getResources().getDisplayMetrics().density + 0.5f); }

    private void pickFile() {
        Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("video/*");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        startActivityForResult(i, PICK_FILE);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == PICK_FILE && resultCode == RESULT_OK && data != null) {
            selectedUri = data.getData();
            try {
                android.database.Cursor c = getContentResolver().query(selectedUri, null, null, null, null);
                if (c != null) {
                    int nameCol = c.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                    int sizeCol = c.getColumnIndex(android.provider.OpenableColumns.SIZE);
                    if (c.moveToFirst()) {
                        selectedName = nameCol >= 0 ? c.getString(nameCol) : "video.mp4";
                        selectedSize = sizeCol >= 0 ? c.getLong(sizeCol) : -1;
                    }
                    c.close();
                }
            } catch (Exception ignored) {}
            if (selectedName == null || selectedName.isEmpty()) selectedName = "video.mp4";
            fileLabel.setText(selectedName + (selectedSize > 0 ? " · " + human(selectedSize) : ""));
            status.setText("הקובץ נבחר. אפשר להתחיל להעלות.");
            link.setText("");
        }
    }

    private String human(long bytes) {
        if (bytes >= 1024L*1024*1024) return String.format(Locale.US, "%.2f GB", bytes/(1024d*1024*1024));
        return String.format(Locale.US, "%.0f MB", bytes/(1024d*1024));
    }

    private void startUpload() {
        final String token = tokenField.getText().toString().trim();
        if (token.isEmpty()) { status.setText("צריך להזין GitHub Token."); return; }
        if (selectedUri == null) { status.setText("צריך לבחור קובץ."); return; }
        uploadButton.setEnabled(false); chooseButton.setEnabled(false); progress.setProgress(0); link.setText("");
        status.setText("מתחבר ל־GitHub…");
        new Thread(() -> {
            try {
                JSONObject release = getRelease(token);
                String uploadUrl = release.getString("upload_url").replace("{?name,label}", "");
                String safeName = selectedName.replaceAll("[^A-Za-z0-9._ -]", "_");
                String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss", Locale.US).format(new Date());
                String assetName = stamp + "-" + safeName;
                String target = uploadUrl + "?name=" + URLEncoder.encode(assetName, "UTF-8");
                long total = selectedSize;
                if (total <= 0) {
                    try (InputStream probe = getContentResolver().openInputStream(selectedUri)) {
                        if (probe == null) throw new Exception("לא ניתן לקרוא את הקובץ.");
                        // Unknown-size providers are rejected to avoid an unsafe non-length upload.
                        throw new Exception("לא ניתן לזהות את גודל הקובץ. בחר קובץ מקומי דרך מנהל הקבצים.");
                    }
                }
                if (total >= 2L*1024*1024*1024) throw new Exception("GitHub דורש שקובץ Release יהיה קטן מ־2 GiB.");
                URL url = new URL(target);
                HttpURLConnection conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setDoOutput(true);
                conn.setConnectTimeout(30000);
                conn.setReadTimeout(120000);
                conn.setFixedLengthStreamingMode(total);
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("Authorization", "Bearer " + token);
                conn.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
                conn.setRequestProperty("Content-Type", "application/octet-stream");
                try (InputStream in = getContentResolver().openInputStream(selectedUri);
                     OutputStream out = conn.getOutputStream()) {
                    if (in == null) throw new Exception("לא ניתן לפתוח את הקובץ.");
                    byte[] buffer = new byte[1024*1024];
                    long sent = 0; int n;
                    while ((n = in.read(buffer)) != -1) {
                        out.write(buffer, 0, n); sent += n;
                        final int pct = (int)Math.min(99, (sent * 100L) / total);
                        runOnUiThread(() -> { progress.setProgress(pct); status.setText("מעלה… " + pct + "%"); });
                    }
                    out.flush();
                }
                int code = conn.getResponseCode();
                InputStream responseStream = code >= 200 && code < 400 ? conn.getInputStream() : conn.getErrorStream();
                String response = readAll(responseStream);
                conn.disconnect();
                if (code != 201) throw new Exception("GitHub החזיר HTTP " + code + ": " + response);
                JSONObject asset = new JSONObject(response);
                String download = asset.getString("browser_download_url");
                runOnUiThread(() -> {
                    progress.setProgress(100);
                    status.setText("ההעלאה הושלמה בהצלחה!");
                    link.setText(download);
                    link.setTextIsSelectable(true);
                    tokenField.setText("");
                    uploadButton.setEnabled(true); chooseButton.setEnabled(true);
                });
            } catch (Exception e) {
                String msg = e.getMessage() == null ? "שגיאה לא ידועה" : e.getMessage();
                runOnUiThread(() -> {
                    status.setText("ההעלאה נכשלה: " + msg);
                    uploadButton.setEnabled(true); chooseButton.setEnabled(true);
                });
            }
        }).start();
    }

    private JSONObject getRelease(String token) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(API + "/releases/tags/" + TAG).openConnection();
        c.setRequestProperty("Accept", "application/vnd.github+json");
        c.setRequestProperty("Authorization", "Bearer " + token);
        c.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
        int code = c.getResponseCode();
        String body = readAll(code >= 200 && code < 400 ? c.getInputStream() : c.getErrorStream());
        c.disconnect();
        if (code == 200) return new JSONObject(body);
        if (code != 404) throw new Exception("בדיקת Release נכשלה (HTTP " + code + "): " + body);
        HttpURLConnection create = (HttpURLConnection) new URL(API + "/releases").openConnection();
        create.setRequestMethod("POST"); create.setDoOutput(true);
        create.setRequestProperty("Accept", "application/vnd.github+json");
        create.setRequestProperty("Authorization", "Bearer " + token);
        create.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
        create.setRequestProperty("Content-Type", "application/json");
        byte[] json = new JSONObject().put("tag_name", TAG).put("name", "StreamPlayer Videos")
                .put("body", "Video files uploaded through StreamPlayer Uploader.").toString().getBytes("UTF-8");
        create.setFixedLengthStreamingMode(json.length);
        try (OutputStream out = create.getOutputStream()) { out.write(json); }
        int created = create.getResponseCode();
        String result = readAll(created >= 200 && created < 400 ? create.getInputStream() : create.getErrorStream());
        create.disconnect();
        if (created != 201) throw new Exception("יצירת Release נכשלה (HTTP " + created + "): " + result);
        return new JSONObject(result);
    }

    private String readAll(InputStream in) throws Exception {
        if (in == null) return "";
        try (InputStream stream = in; java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
            byte[] b = new byte[8192]; int n;
            while ((n = stream.read(b)) != -1) out.write(b, 0, n);
            return new String(out.toByteArray(), "UTF-8");
        }
    }
}
