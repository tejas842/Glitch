import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidMain = path.join(root, 'android', 'app', 'src', 'main');
const manifestPath = path.join(androidMain, 'AndroidManifest.xml');
const resDir = path.join(androidMain, 'res');
const stylesPath = path.join(resDir, 'values', 'styles.xml');
const mainActivityPath = path.join(
  androidMain,
  'java',
  'com',
  'glitchrun',
  'game',
  'MainActivity.java'
);

// 1. Enforce sensorLandscape + hardwareAccelerated + usesCleartextTraffic in AndroidManifest.xml
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, 'utf8');
  if (!xml.includes('android:screenOrientation=')) {
    xml = xml.replace(
      /<activity\s+([^>]*android:name="\.MainActivity")/,
      '<activity android:screenOrientation="sensorLandscape" android:hardwareAccelerated="true" $1'
    );
  } else {
    xml = xml.replace(
      /android:screenOrientation="[^"]*"/,
      'android:screenOrientation="sensorLandscape"'
    );
  }
  if (!xml.includes('android:usesCleartextTraffic')) {
    xml = xml.replace('<application', '<application android:usesCleartextTraffic="true"');
  }
  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Patched AndroidManifest.xml -> sensorLandscape + hardwareAccelerated');
}

// 2. Patch MainActivity.java for true Immersive Sticky Fullscreen (Android 6 API 23 -> Android 15)
if (fs.existsSync(mainActivityPath)) {
  const immersiveJava = `package com.glitchrun.game;

import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        enableImmersiveMode();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enableImmersiveMode();
        }
    }

    private void enableImmersiveMode() {
        View decorView = getWindow().getDecorView();
        decorView.setSystemUiVisibility(
            View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                | View.SYSTEM_UI_FLAG_FULLSCREEN
        );
    }
}
`;
  fs.writeFileSync(mainActivityPath, immersiveJava, 'utf8');
  console.log('Patched MainActivity.java -> Immersive Sticky Fullscreen + keepScreenOn');
}

// 3. Enforce AMOLED #050505 fullscreen window background in styles.xml
if (fs.existsSync(stylesPath)) {
  let styles = fs.readFileSync(stylesPath, 'utf8');
  if (!styles.includes('android:windowFullscreen')) {
    styles = styles.replace(
      '</style>',
      '    <item name="android:windowFullscreen">true</item>\n        <item name="android:windowBackground">#050505</item>\n    </style>'
    );
    fs.writeFileSync(stylesPath, styles, 'utf8');
    console.log('Patched styles.xml -> AMOLED fullscreen');
  }
}

// 4. Copy generated GLITCH RUN PNG icons into Android mipmaps
const icon512 = path.join(root, 'assets', 'icon-512.png');
const icon192 = path.join(root, 'assets', 'icon-192.png');
const mipmaps = ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi'];

if (fs.existsSync(icon512)) {
  for (const density of mipmaps) {
    const dir = path.join(resDir, density);
    if (!fs.existsSync(dir)) continue;
    const src =
      density === 'mipmap-mdpi' || density === 'mipmap-hdpi'
        ? fs.existsSync(icon192)
          ? icon192
          : icon512
        : icon512;
    fs.copyFileSync(src, path.join(dir, 'ic_launcher.png'));
    fs.copyFileSync(src, path.join(dir, 'ic_launcher_round.png'));
    fs.copyFileSync(src, path.join(dir, 'ic_launcher_foreground.png'));
  }
  console.log('Copied GLITCH RUN launcher icons into Android mipmaps');
}
