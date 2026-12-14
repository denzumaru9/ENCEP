package com.encep.app;

import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.PixelFormat;
import android.graphics.drawable.Drawable;

/** Compact WhatsApp-inspired chat bubble with a small directional top tail. */
final class ChatBubbleDrawable extends Drawable {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path path = new Path();
    private final boolean incoming;
    private final float tailWidth;
    private final float tailHeight;
    private final float cornerRadius;

    ChatBubbleDrawable(int color, boolean incoming, float tailWidth, float cornerRadius) {
        this.incoming = incoming;
        this.tailWidth = tailWidth;
        this.tailHeight = tailWidth * 0.82f;
        this.cornerRadius = cornerRadius;
        paint.setColor(color);
        paint.setStyle(Paint.Style.FILL);
    }

    @Override
    public void draw(Canvas canvas) {
        RectF b = new RectF(getBounds());
        float r = Math.min(cornerRadius, Math.min(b.width(), b.height()) / 2f);
        float t = Math.min(tailWidth, b.width() / 4f);
        float h = Math.min(tailHeight, b.height() / 3f);
        path.reset();

        if (incoming) {
            float left = b.left + t;
            path.moveTo(left, b.top);
            path.lineTo(b.right - r, b.top);
            path.quadTo(b.right, b.top, b.right, b.top + r);
            path.lineTo(b.right, b.bottom - r);
            path.quadTo(b.right, b.bottom, b.right - r, b.bottom);
            path.lineTo(left + r, b.bottom);
            path.quadTo(left, b.bottom, left, b.bottom - r);
            path.lineTo(left, b.top + h);
            path.lineTo(b.left, b.top);
            path.close();
        } else {
            float right = b.right - t;
            path.moveTo(b.left + r, b.top);
            path.lineTo(right, b.top);
            path.lineTo(b.right, b.top);
            path.lineTo(right, b.top + h);
            path.lineTo(right, b.bottom - r);
            path.quadTo(right, b.bottom, right - r, b.bottom);
            path.lineTo(b.left + r, b.bottom);
            path.quadTo(b.left, b.bottom, b.left, b.bottom - r);
            path.lineTo(b.left, b.top + r);
            path.quadTo(b.left, b.top, b.left + r, b.top);
            path.close();
        }
        canvas.drawPath(path, paint);
    }

    @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); invalidateSelf(); }
    @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); invalidateSelf(); }
    @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
}
