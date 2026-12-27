package kr.ullim.player;

import android.service.quicksettings.Tile;

/** 빠른 설정 '울림 음장': 누르면 켜고 끔, 길게 누르면 음장 화면 (이 이름은 놓아 둔 버튼과 이어져 있어 바꾸면 안 됨) */
public class FxTile extends Tiles {
    @Override void paint(Tile t) { look(t, R.drawable.ic_w_fx, getString(R.string.t_fx), Now.fxText(), Now.fxOn && (Now.fx > 0 || !Now.preset.isEmpty())); }
    @Override String command() { return "fx"; }
}
