/**
 * Day-of-week rotating night scene background.
 * Images are placed in /public/bg/ as bg-0.webp through bg-6.webp
 * (0=Sunday, 6=Saturday)
 */
// Day themes follow docs/bg-prompts.md (canon):
// bg-0=Sun(雨上がりの港町、ネオンが水面に反射) bg-1=Mon(狭い路地裏の居酒屋横丁、提灯のボケ)
// bg-2=Tue(ネオン街を見下ろす夜空と雲) bg-3=Wed(雨の夜のバー街、ガラスに滲むネオン)
// bg-4=Thu(運河沿いのネオン酒場、水面の光) bg-5=Fri(高架下の飲み屋街、列車の光跡)
// bg-6=Sat(屋上から見下ろすネオン街の海、遠景ボケ)

export default function NightBackground() {
  const src = `/bg/bg-${new Date().getDay()}.webp`;

  return (
    <div
      className="bar-bg-image"
      role="presentation"
      aria-hidden="true"
      style={{ backgroundImage: `url(${src})` }}
    />
  );
}
