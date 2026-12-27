package kr.ullim.player;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

/** 갤럭시 Z 플립 커버 화면 위젯 — 그리기는 Widgets.java. (이 이름은 놓아 둔 위젯과 이어져 있어 바꾸면 안 됨) */
public class CoverWidget extends AppWidgetProvider {
    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { Widgets.placed(c, ids, Widgets.COVER); }
    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { Widgets.placed(c, new int[]{id}, Widgets.COVER); }
}
