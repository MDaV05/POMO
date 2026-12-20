try {
  var bg = { dusk: '#120e10', starlit: '#0b0e18', noir: '#0a0a0c' };
  var scene = 'dusk';
  try {
    var raw = localStorage.getItem('pomo_scene_v1');
    if (raw && Object.prototype.hasOwnProperty.call(bg, raw)) scene = raw;
  } catch (e) {}
  document.documentElement.dataset.scene = scene;
  document.documentElement.style.backgroundColor = bg[scene];
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', bg[scene]);
} catch (e) {}
