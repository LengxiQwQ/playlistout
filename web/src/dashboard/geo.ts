/** ISO 3166-1 markers from the locally served MIT flag-icons atlas. */
const flags = ('ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw'.split(' '));
type GeoKind = 'country' | 'region';

export function geoMarker(value: string, kind: GeoKind): string {
  const code = value.trim().toLowerCase();
  if (kind === 'country') {
    const i = flags.indexOf(code);
    if (i >= 0) {
      return `<span class="geo-marker geo-flag" data-flag="${code}" aria-hidden="true" style="background-position:-${(i % 16) * 20}px -${Math.floor(i / 16) * 15}px"></span>`;
    }
  }
  const path = kind === 'region' ? 'M12 16c4-4 6-7 6-9a6 6 0 0 0-12 0c0 2 2 5 6 9Z M12 7h.01' : 'M6 9a6 6 0 1 0 12 0 6 6 0 0 0-12 0Z M6 9h12 M12 3c3 3 3 9 0 12-3-3-3-9 0-12Z';
  return `<svg class="geo-marker geo-fallback" viewBox="0 0 24 18" aria-hidden="true" focusable="false"><path d="${path}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"></path></svg>`;
}
