// StudyOS v4 Theme Studio Engine (18 original presets + live customizer + account persistence)
window.StudyThemeStudio = (function () {
  const STORAGE_KEY = 'studyos_v4_theme';
  const CUSTOM_KEY = 'studyos_v4_custom_themes';

  const PRESETS = [
    { slug: 'minimal-apple', name: 'Minimal Daylight', category: 'minimal', appearance: 'light', primaryColor: '#0071e3', secondaryColor: '#5e5ce6', bgColor: '#f5f5f7', surfaceColor: '#ffffff', sidebarColor: '#fbfbfd', gradientCss: 'linear-gradient(180deg,#fafafc,#f1f1f5)', cardOpacity: 0.96, glassBlurPx: 14, borderRadiusPx: 16, accentGlow: 0, animationIntensity: 'subtle' },
    { slug: 'amoled-black', name: 'AMOLED Black', category: 'minimal', appearance: 'dark', primaryColor: '#6ea8fe', secondaryColor: '#3dd5a3', bgColor: '#000000', surfaceColor: '#0b0c0e', sidebarColor: '#050506', gradientCss: 'none', cardOpacity: 1, glassBlurPx: 0, borderRadiusPx: 12, accentGlow: 0.08, animationIntensity: 'subtle' },
    { slug: 'hero-crimson', name: 'Crimson Vanguard', category: 'hero', appearance: 'dark', primaryColor: '#e62429', secondaryColor: '#f5b700', bgColor: '#120a0b', surfaceColor: '#1c1113', sidebarColor: '#160c0e', gradientCss: 'radial-gradient(ellipse at top right,rgba(230,36,41,.16),transparent 55%)', cardOpacity: 0.9, glassBlurPx: 12, borderRadiusPx: 14, accentGlow: 0.22, animationIntensity: 'normal' },
    { slug: 'arc-reactor', name: 'Arc Forge', category: 'hero', appearance: 'dark', primaryColor: '#f5a623', secondaryColor: '#38bdf8', bgColor: '#140c0a', surfaceColor: '#1f1310', sidebarColor: '#180e0b', gradientCss: 'radial-gradient(ellipse at 85% 10%,rgba(56,189,248,.14),transparent 48%)', cardOpacity: 0.88, glassBlurPx: 14, borderRadiusPx: 12, accentGlow: 0.28, animationIntensity: 'normal' },
    { slug: 'web-runner', name: 'Metro Crimson', category: 'hero', appearance: 'dark', primaryColor: '#ef4444', secondaryColor: '#3b82f6', bgColor: '#0c1020', surfaceColor: '#141b30', sidebarColor: '#0f1526', gradientCss: 'radial-gradient(ellipse at top left,rgba(239,68,68,.16),transparent 50%)', cardOpacity: 0.9, glassBlurPx: 12, borderRadiusPx: 14, accentGlow: 0.2, animationIntensity: 'normal' },
    { slug: 'assembly-gold', name: 'Initiative Gold', category: 'hero', appearance: 'dark', primaryColor: '#eab308', secondaryColor: '#38bdf8', bgColor: '#0b1020', surfaceColor: '#131a31', sidebarColor: '#0e1427', gradientCss: 'radial-gradient(ellipse at top right,rgba(234,179,8,.14),transparent 52%)', cardOpacity: 0.92, glassBlurPx: 10, borderRadiusPx: 14, accentGlow: 0.18, animationIntensity: 'subtle' },
    { slug: 'cobalt-sentinel', name: 'Sentinel Blue', category: 'hero', appearance: 'dark', primaryColor: '#2563eb', secondaryColor: '#94a3b8', bgColor: '#090f1d', surfaceColor: '#111a2e', sidebarColor: '#0d1424', gradientCss: 'linear-gradient(160deg,#0b1326,#090f1d)', cardOpacity: 0.94, glassBlurPx: 10, borderRadiusPx: 12, accentGlow: 0.16, animationIntensity: 'subtle' },
    { slug: 'dark-knight', name: 'Gotham Slate', category: 'hero', appearance: 'dark', primaryColor: '#facc15', secondaryColor: '#64748b', bgColor: '#0a0b0e', surfaceColor: '#14161c', sidebarColor: '#0f1116', gradientCss: 'radial-gradient(ellipse at top,rgba(250,204,21,.08),transparent 46%)', cardOpacity: 0.96, glassBlurPx: 8, borderRadiusPx: 8, accentGlow: 0.14, animationIntensity: 'subtle' },
    { slug: 'metropolis-sky', name: 'Metropolis', category: 'hero', appearance: 'light', primaryColor: '#1d4ed8', secondaryColor: '#dc2626', bgColor: '#eef4fc', surfaceColor: '#ffffff', sidebarColor: '#f6f9fe', gradientCss: 'radial-gradient(ellipse at top right,rgba(29,78,216,.12),transparent 55%)', cardOpacity: 0.94, glassBlurPx: 12, borderRadiusPx: 14, accentGlow: 0.08, animationIntensity: 'subtle' },
    { slug: 'speedforce', name: 'Velocity Bolt', category: 'hero', appearance: 'dark', primaryColor: '#f59e0b', secondaryColor: '#dc2626', bgColor: '#16090b', surfaceColor: '#231013', sidebarColor: '#1b0c0f', gradientCss: 'radial-gradient(ellipse at 20% 20%,rgba(245,158,11,.18),transparent 48%)', cardOpacity: 0.9, glassBlurPx: 12, borderRadiusPx: 14, accentGlow: 0.25, animationIntensity: 'normal' },
    { slug: 'league-prime', name: 'Apex League', category: 'hero', appearance: 'dark', primaryColor: '#38bdf8', secondaryColor: '#f59e0b', bgColor: '#0b1019', surfaceColor: '#131b29', sidebarColor: '#0e1420', gradientCss: 'radial-gradient(ellipse at top left,rgba(56,189,248,.14),transparent 55%)', cardOpacity: 0.9, glassBlurPx: 14, borderRadiusPx: 12, accentGlow: 0.2, animationIntensity: 'subtle' },
    { slug: 'cyberpunk-2099', name: 'Cyberpunk', category: 'cosmic', appearance: 'dark', primaryColor: '#f4e409', secondaryColor: '#00f0ff', bgColor: '#0c0d14', surfaceColor: '#151724', sidebarColor: '#10121c', gradientCss: 'radial-gradient(ellipse at 90% 10%,rgba(0,240,255,.14),transparent 48%)', cardOpacity: 0.88, glassBlurPx: 14, borderRadiusPx: 6, accentGlow: 0.3, animationIntensity: 'normal' },
    { slug: 'midnight-ink', name: 'Midnight', category: 'minimal', appearance: 'dark', primaryColor: '#6e9bf7', secondaryColor: '#3cc2b3', bgColor: '#0f1216', surfaceColor: '#161b22', sidebarColor: '#12161c', gradientCss: 'none', cardOpacity: 0.98, glassBlurPx: 0, borderRadiusPx: 14, accentGlow: 0, animationIntensity: 'subtle' },
    { slug: 'galaxy-drift', name: 'Galaxy', category: 'cosmic', appearance: 'dark', primaryColor: '#818cf8', secondaryColor: '#38bdf8', bgColor: '#090b1a', surfaceColor: '#12162e', sidebarColor: '#0d1022', gradientCss: 'radial-gradient(ellipse at 15% 15%,rgba(129,140,248,.22),transparent 52%)', cardOpacity: 0.86, glassBlurPx: 16, borderRadiusPx: 16, accentGlow: 0.24, animationIntensity: 'normal' },
    { slug: 'neon-synth', name: 'Neon Grid', category: 'cosmic', appearance: 'dark', primaryColor: '#22d3ee', secondaryColor: '#f472b6', bgColor: '#0a0e17', surfaceColor: '#121928', sidebarColor: '#0d121d', gradientCss: 'radial-gradient(ellipse at 80% 0%,rgba(244,114,182,.16),transparent 48%)', cardOpacity: 0.86, glassBlurPx: 16, borderRadiusPx: 14, accentGlow: 0.32, animationIntensity: 'normal' },
    { slug: 'nature-sage', name: 'Nature Sage', category: 'nature', appearance: 'light', primaryColor: '#2d6a4f', secondaryColor: '#b07d4f', bgColor: '#f2f5f0', surfaceColor: '#ffffff', sidebarColor: '#eaf0e7', gradientCss: 'radial-gradient(ellipse at top right,rgba(45,106,79,.1),transparent 55%)', cardOpacity: 0.96, glassBlurPx: 8, borderRadiusPx: 14, accentGlow: 0, animationIntensity: 'subtle' },
    { slug: 'ocean-tide', name: 'Ocean', category: 'nature', appearance: 'light', primaryColor: '#0369a1', secondaryColor: '#0f766e', bgColor: '#eef6fa', surfaceColor: '#ffffff', sidebarColor: '#e4f0f7', gradientCss: 'radial-gradient(ellipse at top left,rgba(3,105,161,.12),transparent 55%)', cardOpacity: 0.95, glassBlurPx: 10, borderRadiusPx: 14, accentGlow: 0.04, animationIntensity: 'subtle' },
    { slug: 'sunset-amber', name: 'Sunset', category: 'nature', appearance: 'light', primaryColor: '#c2410c', secondaryColor: '#d97706', bgColor: '#fbf3ee', surfaceColor: '#fffdfb', sidebarColor: '#f6eae2', gradientCss: 'radial-gradient(ellipse at top right,rgba(194,65,12,.12),transparent 55%)', cardOpacity: 0.95, glassBlurPx: 10, borderRadiusPx: 16, accentGlow: 0.05, animationIntensity: 'subtle' }
  ];

  function applyTheme(t, persistLocal = true) {
    if (!t) return;
    const r = document.documentElement;
    r.setAttribute('data-theme', t.appearance === 'light' ? 'light' : 'dark');
    r.style.setProperty('--accent', t.primaryColor);
    r.style.setProperty('--accent-hover', t.primaryColor);
    r.style.setProperty('--theme-secondary', t.secondaryColor || '#0f766e');
    r.style.setProperty('--bg', t.bgColor);
    r.style.setProperty('--surface', t.surfaceColor);
    r.style.setProperty('--sidebar-bg', t.sidebarColor);
    r.style.setProperty('--theme-gradient', t.gradientCss || 'none');
    r.style.setProperty('--theme-glass-blur', `${t.glassBlurPx || 0}px`);
    r.style.setProperty('--radius-lg', `${t.borderRadiusPx || 14}px`);
    r.style.setProperty('--theme-accent-glow', String(t.accentGlow || 0));
    r.style.setProperty('--theme-bg-image', t.bgImageUrl ? `url("${t.bgImageUrl}")` : 'none');
    document.body.classList.add('custom-theme-active');
    document.body.classList.toggle('anim-none', t.animationIntensity === 'none');
    if (persistLocal) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(t)); } catch (_) {}
    }
  }

  function resetTheme() {
    const r = document.documentElement;
    ['--accent', '--accent-hover', '--theme-secondary', '--bg', '--surface', '--sidebar-bg', '--theme-gradient', '--theme-glass-blur', '--radius-lg', '--theme-accent-glow', '--theme-bg-image'].forEach(k => r.style.removeProperty(k));
    document.body.classList.remove('custom-theme-active', 'anim-none');
    try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
  }

  function loadCustomThemes() {
    try { return JSON.parse(localStorage.getItem(CUSTOM_KEY) || '[]'); } catch (_) { return []; }
  }

  function saveCustomTheme(t) {
    const list = loadCustomThemes();
    const copy = { ...t, slug: 'custom-' + Date.now().toString(36), category: 'custom' };
    list.unshift(copy);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (_) {}
    return copy;
  }

  function deleteCustomTheme(slug) {
    const list = loadCustomThemes().filter(x => x.slug !== slug);
    try { localStorage.setItem(CUSTOM_KEY, JSON.stringify(list)); } catch (_) {}
    return list;
  }

  function loadActiveTheme() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return null;
  }

  // Auto-apply saved custom theme on load
  const saved = loadActiveTheme();
  if (saved) applyTheme(saved, false);

  return { PRESETS, applyTheme, resetTheme, loadCustomThemes, saveCustomTheme, deleteCustomTheme, loadActiveTheme };
})();
