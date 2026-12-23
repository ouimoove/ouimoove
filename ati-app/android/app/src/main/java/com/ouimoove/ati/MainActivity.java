package com.ouimoove.ati;

import android.graphics.Color;
import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

// Android 15+ draws the page behind the status and navigation bars, and lets
// the keyboard cover it. Same answer as in the OuiMoove app: keep the page
// clear of all three with padding. The bars' icons stay light, because the
// window behind them is dark green (AppTheme).
public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SystemBarStyle onGreen = SystemBarStyle.dark(Color.TRANSPARENT);
        EdgeToEdge.enable(this, onGreen, onGreen);
        super.onCreate(savedInstanceState);

        ViewCompat.setOnApplyWindowInsetsListener(getBridge().getWebView(), (view, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime());
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
    }
}
