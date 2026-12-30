package com.studyos.app.blocker;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.Locale;

/**
 * Clean full-screen StudyOS Focus Shield shown whenever a blocked app or website is opened
 * during an active Focus Timer session.
 */
public class FocusBlockActivity extends Activity {
    public static final String EXTRA_TARGET_LABEL = "targetLabel";
    public static final String EXTRA_BLOCK_TYPE = "blockType"; // "app" | "website"

    private final Handler handler = new Handler(Looper.getMainLooper());
    private TextView countdownView;

    private final Runnable tickRunnable = new Runnable() {
        @Override
        public void run() {
            updateCountdown();
            if (!FocusBlockerStore.isBlockingNow(FocusBlockActivity.this)) {
                finish();
                return;
            }
            handler.postDelayed(this, 1000L);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        String targetLabel = getIntent().getStringExtra(EXTRA_TARGET_LABEL);
        String blockType = getIntent().getStringExtra(EXTRA_BLOCK_TYPE);
        if (targetLabel == null || targetLabel.trim().isEmpty()) {
            targetLabel = "website".equals(blockType) ? "This website" : "This app";
        }

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#0B0E14"));
        int pad = dp(28);
        root.setPadding(pad, pad, pad, pad);

        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#141923"));
        cardBg.setCornerRadius(dp(22));
        cardBg.setStroke(dp(1), Color.parseColor("#243044"));
        card.setBackground(cardBg);
        int cardPad = dp(26);
        card.setPadding(cardPad, cardPad, cardPad, cardPad);

        TextView badge = new TextView(this);
        badge.setText("STUDYOS FOCUS SHIELD");
        badge.setTextColor(Color.parseColor("#60A5FA"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        badge.setTypeface(Typeface.DEFAULT_BOLD);
        badge.setLetterSpacing(0.1f);
        card.addView(badge);

        TextView title = new TextView(this);
        title.setText("Stay Focused");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        titleLp.topMargin = dp(10);
        card.addView(title, titleLp);

        TextView desc = new TextView(this);
        String kind = "website".equals(blockType) ? "website" : "app";
        desc.setText(targetLabel + " is blocked while your Focus session is running. Return to StudyOS and finish strong.");
        desc.setTextColor(Color.parseColor("#9CA3AF"));
        desc.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        desc.setGravity(Gravity.CENTER);
        desc.setLineSpacing(dp(3), 1.0f);
        LinearLayout.LayoutParams descLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        descLp.topMargin = dp(10);
        card.addView(desc, descLp);

        countdownView = new TextView(this);
        countdownView.setTextColor(Color.WHITE);
        countdownView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 32);
        countdownView.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        countdownView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams countLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        countLp.topMargin = dp(20);
        countLp.bottomMargin = dp(22);
        card.addView(countdownView, countLp);

        Button backBtn = new Button(this);
        backBtn.setText("Back to StudyOS");
        backBtn.setAllCaps(false);
        backBtn.setTextColor(Color.WHITE);
        backBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        backBtn.setTypeface(Typeface.DEFAULT_BOLD);
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(Color.parseColor("#1F4DB8"));
        btnBg.setCornerRadius(dp(14));
        backBtn.setBackground(btnBg);
        backBtn.setPadding(dp(22), dp(14), dp(22), dp(14));
        backBtn.setOnClickListener(v -> returnToStudyOs());
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        card.addView(backBtn, btnLp);

        TextView note = new TextView(this);
        note.setText("Blocked " + kind + " will unlock automatically when your timer finishes.");
        note.setTextColor(Color.parseColor("#6B7280"));
        note.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        note.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams noteLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        noteLp.topMargin = dp(12);
        card.addView(note, noteLp);

        root.addView(card, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        setContentView(root);
        updateCountdown();
    }

    private void updateCountdown() {
        long endsAt = FocusBlockerStore.getEndsAtMillis(this);
        if (endsAt <= 0L) {
            countdownView.setText("FOCUS ON");
            return;
        }
        long remainingSec = Math.max(0L, (endsAt - System.currentTimeMillis()) / 1000L);
        long h = remainingSec / 3600L;
        long m = (remainingSec % 3600L) / 60L;
        long s = remainingSec % 60L;
        if (h > 0) {
            countdownView.setText(String.format(Locale.ROOT, "%02d:%02d:%02d", h, m, s));
        } else {
            countdownView.setText(String.format(Locale.ROOT, "%02d:%02d", m, s));
        }
    }

    private void returnToStudyOs() {
        Intent launch = getPackageManager().getLaunchIntentForPackage(getPackageName());
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            startActivity(launch);
        }
        finish();
    }

    @Override
    protected void onResume() {
        super.onResume();
        handler.post(tickRunnable);
    }

    @Override
    protected void onPause() {
        super.onPause();
        handler.removeCallbacks(tickRunnable);
    }

    @Override
    public void onBackPressed() {
        returnToStudyOs();
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics());
    }
}
