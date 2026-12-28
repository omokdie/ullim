package kr.ullim.player;

import android.service.quicksettings.Tile;

/** 빠른 설정 '울림 재생' (이 이름은 놓아 둔 버튼과 이어져 있어 바꾸면 안 됨) */
public class PlayTile extends Tiles {
    @Override void paint(Tile t) {
        look(t, Widgets.glyph(), getString(R.string.t_play),
                Now.hasTrack ? Now.title : getString(R.string.w_empty), Now.playing);
    }
    @Override String command() { return "toggle"; }
}
