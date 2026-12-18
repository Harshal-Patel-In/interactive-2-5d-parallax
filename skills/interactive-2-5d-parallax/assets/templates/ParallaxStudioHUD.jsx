import React, { useState, useEffect, useRef, useCallback } from 'react';

const STUDIO_STYLES = `
  .phud-drawer {
    width: min(348px, calc(100vw - 24px));
    max-height: calc(100dvh - 82px);
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .phud-scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-width: thin;
    scrollbar-color: rgba(240, 230, 210, 0.22) transparent;
  }
  @media (max-height: 520px) {
    #parallax-studio-hud {
      bottom: max(8px, env(safe-area-inset-bottom)) !important;
      gap: 6px !important;
    }
    .phud-drawer {
      width: min(440px, calc(100vw - 24px)) !important;
      max-height: calc(100dvh - 64px) !important;
      padding: 10px 12px !important;
      border-radius: 18px !important;
    }
    .phud-scroll {
      max-height: none !important;
    }
  }
  .phud-scroll::-webkit-scrollbar {
    width: 4px;
    height: 4px;
  }
  .phud-scroll::-webkit-scrollbar-track {
    background: transparent;
  }
  .phud-scroll::-webkit-scrollbar-thumb {
    background: rgba(240, 230, 210, 0.20);
    border-radius: 9999px;
  }
  .phud-scroll::-webkit-scrollbar-thumb:hover {
    background: rgba(240, 230, 210, 0.36);
  }
`;

const ICON_PROPS = {
  width: 14,
  height: 14,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  style: { flexShrink: 0, display: 'block' },
};

const BrandMark = () => (
  <svg width="14" height="14" viewBox="4 4 56 56" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
    <polygon points="8,34 22,34 34,56 20,56" />
    <polygon points="19,21 33,21 45,43 31,43" />
    <polygon points="30,8 44,8 56,30 42,30" />
  </svg>
);

const IconClose = () => (
  <svg {...ICON_PROPS}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const IconWind = () => (
  <svg {...ICON_PROPS}>
    <path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2" />
    <path d="M9.6 4.6A2 2 0 1 1 11 8H2" />
    <path d="M12.6 19.4A2 2 0 1 0 14 16H2" />
  </svg>
);

const IconPhone = () => (
  <svg {...ICON_PROPS}>
    <rect x="6" y="2" width="12" height="20" rx="2.5" />
    <line x1="12" y1="18" x2="12.01" y2="18" />
  </svg>
);

const IconSliders = () => (
  <svg {...ICON_PROPS}>
    <line x1="4" y1="21" x2="4" y2="14" />
    <line x1="4" y1="10" x2="4" y2="3" />
    <line x1="12" y1="21" x2="12" y2="12" />
    <line x1="12" y1="8" x2="12" y2="3" />
    <line x1="20" y1="21" x2="20" y2="16" />
    <line x1="20" y1="12" x2="20" y2="3" />
    <line x1="1" y1="14" x2="7" y2="14" />
    <line x1="9" y1="8" x2="15" y2="8" />
    <line x1="17" y1="16" x2="23" y2="16" />
  </svg>
);

const IconChevronUp = () => (
  <svg {...ICON_PROPS} width={12} height={12}>
    <polyline points="18 15 12 9 6 15" />
  </svg>
);

const IconChevronDown = () => (
  <svg {...ICON_PROPS} width={12} height={12}>
    <polyline points="6 9 12 15 18 9" />
  </svg>
);

const IconEye = () => (
  <svg {...ICON_PROPS} width={12} height={12}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconEyeOff = () => (
  <svg {...ICON_PROPS} width={12} height={12}>
    <path d="M17.94 17.94A10.9 10.9 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94" />
    <path d="M9.9 4.24A10.9 10.9 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19" />
    <line x1="1" y1="1" x2="23" y2="23" />
  </svg>
);

const IconPin = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const IconSave = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z" />
    <polyline points="17 21 17 13 7 13 7 21" />
    <polyline points="7 3 7 8 15 8" />
  </svg>
);

const IconVideo = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <polygon points="23 7 16 12 23 17 23 7" />
    <rect x="1" y="5" width="15" height="14" rx="2" ry="2" />
  </svg>
);

const IconExport = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <polyline points="16 18 22 12 16 6" />
    <polyline points="8 6 2 12 8 18" />
  </svg>
);

const IconCopy = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

const IconDownload = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

const IconCheck = () => (
  <svg {...ICON_PROPS} width={13} height={13}>
    <polyline points="20 6 9 17 4 12" />
  </svg>
);

/**
 * Parallax Studio HUD v4.5 — Unified Floating Pill Design System
 */
export function ParallaxStudioHUD({
  telemetry,
  onTelemetryChange,
  layers = [],
  onUpdateLayers,
  moodPresets = [],
  onFinalize,
  generateCleanExportCode,
  onRecordLoop,
  isRecording = false,
  onInteractionPauseChange,
  capabilities = { hasWind: true, hasDrift: true, hasParticles: true },
  depthStatusMap = {},
  needsGyroPermission = false,
  onRequestGyroPermission,
  notes = [],
  onAddNote,
  sceneAspect = 1.778,
  isWideViewport = false,
  isNarrowViewport = false,
  viewportAspect = 1.778,
  onPinModeChange,
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('controls');
  const [syncStatus, setSyncStatus] = useState('');
  const [isPinMode, setIsPinMode] = useState(false);
  const [pendingPin, setPendingPin] = useState(null);
  const [noteText, setNoteText] = useState('');
  const [exportModalCode, setExportModalCode] = useState(null);
  const [finalizedSaved, setFinalizedSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [openStageFile, setOpenStageFile] = useState(null);
  const toastTimerRef = React.useRef(null);
  const copiedTimerRef = React.useRef(null);

  useEffect(() => () => {
    clearTimeout(toastTimerRef.current);
    clearTimeout(copiedTimerRef.current);
  }, []);

  useEffect(() => {
    const releasePause = () => onInteractionPauseChange?.(false);
    window.addEventListener('pointerup', releasePause);
    window.addEventListener('pointercancel', releasePause);
    return () => {
      window.removeEventListener('pointerup', releasePause);
      window.removeEventListener('pointercancel', releasePause);
    };
  }, [onInteractionPauseChange]);

  useEffect(() => {
    if (!isPinMode) return;
    const handleCanvasClick = (e) => {
      if (e.target.closest('#parallax-studio-hud') || e.target.closest('#parallax-export-modal')) return;
      const normX = parseFloat((e.clientX / window.innerWidth).toFixed(3));
      const normY = parseFloat((e.clientY / window.innerHeight).toFixed(3));
      setPendingPin({ x: normX, y: normY });
      setDrawerOpen(true);
      setActiveTab('notes');
    };
    window.addEventListener('click', handleCanvasClick);
    return () => window.removeEventListener('click', handleCanvasClick);
  }, [isPinMode]);

  useEffect(() => {
    onPinModeChange?.(isPinMode);
  }, [isPinMode, onPinModeChange]);

  const pauseOnSlider = useCallback(() => onInteractionPauseChange?.(true), [onInteractionPauseChange]);

  const showToast = (msg) => {
    clearTimeout(toastTimerRef.current);
    setSyncStatus(msg);
    toastTimerRef.current = setTimeout(() => setSyncStatus(''), 3200);
  };

  const getIpcHeaders = () => {
    const token = typeof document !== 'undefined'
      ? document.querySelector('meta[name="parallax-ipc-token"]')?.getAttribute('content') || ''
      : '';
    return token ? { 'Content-Type': 'application/json', 'X-Parallax-Token': token } : { 'Content-Type': 'application/json' };
  };

  const handleSaveAndSync = async () => {
    setSyncStatus('Syncing...');
    const payload = {
      version: '4.5.0',
      timestamp: new Date().toISOString(),
      telemetry,
      layersOrder: layers.map((l) => ({
        file: l.file,
        z: l.z,
        visible: l.visible !== false,
        wiggle: l.wiggle,
        scale: l.scale ?? 1.0,
        offsetX: l.offsetX ?? 0.0,
        offsetY: l.offsetY ?? 0.0,
        floatAmp: l.floatAmp ?? 0.0,
        opacity: l.opacity ?? 1.0,
        blendMode: l.blendMode || 'normal',
      })),
      notes,
    };

    try {
      const res = await fetch('/api/parallax/save-telemetry', {
        method: 'POST',
        headers: getIpcHeaders(),
        body: JSON.stringify(payload, null, 2),
      });
      if (res.ok) {
        showToast('Saved to .parallax/session.json');
        return;
      }
    } catch {
      // Fallback below
    }

    localStorage.setItem('parallax_session_telemetry', JSON.stringify(payload));
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'session.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Downloaded session.json');
  };

  const handleFinalizeExport = async () => {
    const cleanCode = generateCleanExportCode ? generateCleanExportCode(telemetry, layers) : '';
    let savedToDisk = false;

    if (cleanCode) {
      try {
        const res = await fetch('/api/parallax/finalize', {
          method: 'POST',
          headers: getIpcHeaders(),
          body: JSON.stringify({ code: cleanCode, telemetry }),
        });
        if (res.ok) savedToDisk = true;
      } catch {
        // Fallback to modal
      }
    }

    if (savedToDisk) {
      setFinalizedSaved(true);
      showToast('Wrote clean src/ParallaxBackground.jsx');
    } else {
      setFinalizedSaved(false);
    }
    if (cleanCode) {
      setExportModalCode(cleanCode);
    } else if (onFinalize) {
      onFinalize();
    }
  };

  const handleDownloadCleanFile = () => {
    if (!exportModalCode) return;
    const blob = new Blob([exportModalCode], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'ParallaxBackground.jsx';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyCode = async () => {
    if (!exportModalCode) return;
    try {
      await navigator.clipboard.writeText(exportModalCode);
      clearTimeout(copiedTimerRef.current);
      setCopied(true);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleCreateNote = () => {
    const trimmed = noteText.trim().slice(0, 500);
    if (!pendingPin || !trimmed || notes.length >= 200) return;
    onAddNote?.({
      id: Date.now(),
      timestamp: new Date().toISOString(),
      x: pendingPin.x,
      y: pendingPin.y,
      text: trimmed,
      resolved: false,
    });
    setPendingPin(null);
    setNoteText('');
    setIsPinMode(false);
    onInteractionPauseChange?.(false);
  };

  const moveLayerOrder = (displayIndex, dir) => {
    const len = layers.length;
    const idx = len - 1 - displayIndex;
    const targetIdx = idx - dir;
    if (targetIdx < 0 || targetIdx >= len) return;

    const next = layers.map((l) => ({ ...l }));
    const zA = next[idx].z;
    const zB = next[targetIdx].z;
    const pFactorA = next[idx].parallaxFactor;
    const pFactorB = next[targetIdx].parallaxFactor;
    const tiltA = next[idx].maxTiltScale;
    const tiltB = next[targetIdx].maxTiltScale;
    const temp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = temp;
    next[idx].z = zA;
    next[targetIdx].z = zB;
    if (pFactorA !== undefined && pFactorB !== undefined) {
      next[idx].parallaxFactor = pFactorA;
      next[targetIdx].parallaxFactor = pFactorB;
    }
    if (tiltA !== undefined && tiltB !== undefined) {
      next[idx].maxTiltScale = tiltA;
      next[targetIdx].maxTiltScale = tiltB;
    }
    onUpdateLayers?.(next);
  };

  const toggleLayerVisibility = (displayIndex) => {
    const idx = layers.length - 1 - displayIndex;
    const next = layers.map((l, i) => (i === idx ? { ...l, visible: l.visible === false } : l));
    onUpdateLayers?.(next);
  };

  const rawProfile = telemetry.motionProfile || 'medium';
  const profile = rawProfile === 'subtle' ? 'medium' : rawProfile === 'bold' ? 'high' : rawProfile;
  const ambientOn = telemetry.ambientEnabled !== false;
  const moodList =
    Array.isArray(moodPresets) && moodPresets.length > 0
      ? moodPresets
      : [
          { id: 'original', label: 'Original' },
          { id: 'dusk', label: 'Golden Dusk' },
          { id: 'moonlit', label: 'Moonlit' },
        ];

  return (
    <>
      <div
        id="parallax-studio-hud"
        style={{
          position: 'fixed',
          bottom: 'max(16px, env(safe-area-inset-bottom))',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 9999,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '10px',
          maxWidth: 'calc(100vw - 16px)',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          userSelect: 'none',
          pointerEvents: 'none',
        }}
      >
        <style>{STUDIO_STYLES}</style>

        {drawerOpen && (
          <div
            className="phud-drawer"
            style={{
              pointerEvents: 'auto',
              backgroundColor: 'rgba(20, 18, 16, 0.84)',
              color: '#ede8dc',
              padding: '14px',
              borderRadius: '24px',
              border: '1px solid rgba(240, 230, 210, 0.14)',
              boxShadow: '0 24px 56px rgba(0, 0, 0, 0.56), inset 0 1px 0 rgba(255, 255, 255, 0.06)',
              backdropFilter: 'blur(24px) saturate(140%)',
              WebkitBackdropFilter: 'blur(24px) saturate(140%)',
              fontSize: '12px',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 2px 10px', marginBottom: '10px', borderBottom: '1px solid rgba(240, 230, 210, 0.08)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: '#f0e6d2' }}>
                <BrandMark />
                <span style={{ fontWeight: 600, letterSpacing: '0.04em', fontSize: '12px' }}>
                  Parallax Studio
                </span>
              </div>
              <button
                onClick={() => setDrawerOpen(false)}
                style={{
                  width: '26px',
                  height: '26px',
                  borderRadius: '9999px',
                  border: '1px solid rgba(240, 230, 210, 0.1)',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  color: 'rgba(237, 232, 220, 0.72)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  transition: 'background-color 0.18s ease',
                }}
                title="Minimize Studio"
              >
                <IconClose />
              </button>
            </div>

            <div style={{ display: 'flex', backgroundColor: 'rgba(12, 11, 10, 0.6)', padding: '3px', borderRadius: '9999px', marginBottom: '12px', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
              {[
                { id: 'controls', label: 'Controls' },
                { id: 'layers', label: `Layers (${layers.length})` },
                { id: 'notes', label: notes.length ? `Notes (${notes.length})` : 'Notes' },
              ].map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    style={{
                      flex: 1,
                      padding: '6px 0',
                      borderRadius: '9999px',
                      fontSize: '11px',
                      fontWeight: active ? 600 : 500,
                      border: 'none',
                      cursor: 'pointer',
                      backgroundColor: active ? '#f0e6d2' : 'transparent',
                      color: active ? '#181614' : 'rgba(237, 232, 220, 0.66)',
                      transition: 'all 0.18s ease',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>

            {activeTab === 'controls' && (
              <div className="phud-scroll" style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: 'min(42dvh, 286px)', paddingRight: '4px' }}>
                <div>
                  <div style={{ color: 'rgba(237, 232, 220, 0.65)', fontSize: '11px', marginBottom: '6px', fontWeight: 500 }}>
                    Atmosphere Mood
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {moodList.map((m) => {
                      const active = (telemetry.moodPreset || 'original') === m.id;
                      return (
                        <button
                          key={m.id}
                          onClick={() => onTelemetryChange('moodPreset', m.id)}
                          style={{
                            flex: '1 1 0',
                            minWidth: '88px',
                            padding: '6px 10px',
                            borderRadius: '9999px',
                            fontSize: '11px',
                            fontWeight: active ? 600 : 500,
                            border: active ? '1px solid #f0e6d2' : '1px solid rgba(240, 230, 210, 0.12)',
                            cursor: 'pointer',
                            backgroundColor: active ? '#f0e6d2' : 'rgba(255, 255, 255, 0.04)',
                            color: active ? '#181614' : 'rgba(237, 232, 220, 0.78)',
                            transition: 'all 0.18s ease',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                          title={m.label}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <SliderRow
                  label="Parallax Depth"
                  valueLabel={`${(telemetry.parallaxScale ?? 1.0).toFixed(2)}x`}
                  min={0.2}
                  max={2.0}
                  step={0.05}
                  value={telemetry.parallaxScale ?? 1.0}
                  onPointerDown={pauseOnSlider}
                  onChange={(v) => onTelemetryChange('parallaxScale', v)}
                />

                <SliderRow
                  label="Inertial Smoothness (α)"
                  valueLabel={(telemetry.lerpAlpha ?? 0.06).toFixed(3)}
                  min={0.015}
                  max={0.18}
                  step={0.005}
                  value={telemetry.lerpAlpha ?? 0.06}
                  onPointerDown={pauseOnSlider}
                  onChange={(v) => onTelemetryChange('lerpAlpha', v)}
                />

                <SliderRow
                  label="Atmospheric Haze"
                  valueLabel={`${Math.round((telemetry.hazeStrength ?? 0.0) * 100)}%`}
                  min={0}
                  max={0.35}
                  step={0.01}
                  value={telemetry.hazeStrength ?? 0.0}
                  onPointerDown={pauseOnSlider}
                  onChange={(v) => onTelemetryChange('hazeStrength', v)}
                />

                <SliderRow
                  label="Dynamic Cast Shadows"
                  valueLabel={`${Math.round((telemetry.dynamicShadow ?? 0.0) * 100)}%`}
                  min={0}
                  max={1.0}
                  step={0.05}
                  value={telemetry.dynamicShadow ?? 0.0}
                  onPointerDown={pauseOnSlider}
                  onChange={(v) => onTelemetryChange('dynamicShadow', v)}
                />

                {capabilities.hasWind && (
                  <SliderRow
                    label="Foliage Wind Sway"
                    valueLabel={`${Math.round((telemetry.windSway ?? 1.0) * 100)}%`}
                    min={0}
                    max={2.0}
                    step={0.05}
                    value={telemetry.windSway ?? 1.0}
                    onPointerDown={pauseOnSlider}
                    onChange={(v) => onTelemetryChange('windSway', v)}
                  />
                )}

                {capabilities.hasDrift && (
                  <SliderRow
                    label="Cloud Drift Speed"
                    valueLabel={`${(telemetry.driftMultiplier ?? 1.0).toFixed(1)}x`}
                    min={0}
                    max={3.0}
                    step={0.1}
                    value={telemetry.driftMultiplier ?? 1.0}
                    onPointerDown={pauseOnSlider}
                    onChange={(v) => onTelemetryChange('driftMultiplier', v)}
                  />
                )}

                <SliderRow
                  label="Focal Z-Depth"
                  valueLabel={(telemetry.focalTargetZ ?? 31.7).toFixed(1)}
                  min={0}
                  max={50}
                  step={0.5}
                  value={telemetry.focalTargetZ ?? 31.7}
                  onPointerDown={pauseOnSlider}
                  onChange={(v) => onTelemetryChange('focalTargetZ', v)}
                />

                <SliderRow
                  label="DoF Bokeh Blur"
                  valueLabel={(telemetry.bokehScale ?? 0.0).toFixed(1)}
                  min={0}
                  max={10}
                  step={0.5}
                  value={telemetry.bokehScale ?? 0.0}
                  onPointerDown={pauseOnSlider}
                  onChange={(v) => onTelemetryChange('bokehScale', v)}
                />

                {capabilities.hasEmitter && (
                  <SliderRow
                    label="Emitter Light Glow"
                    valueLabel={`${Math.round((telemetry.emitterGlow ?? 1.0) * 100)}%`}
                    min={0}
                    max={2.0}
                    step={0.05}
                    value={telemetry.emitterGlow ?? 1.0}
                    onPointerDown={pauseOnSlider}
                    onChange={(v) => onTelemetryChange('emitterGlow', v)}
                  />
                )}

                {capabilities.hasDepthRelief && (
                  <>
                    <SliderRow
                      label="Internal Depth Relief"
                      valueLabel={`${Math.round((telemetry.depthRelief ?? 1.0) * 100)}%`}
                      min={0}
                      max={4.0}
                      step={0.1}
                      value={telemetry.depthRelief ?? 1.0}
                      onPointerDown={pauseOnSlider}
                      onChange={(v) => onTelemetryChange('depthRelief', v)}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px' }}>
                      <span style={{ color: 'rgba(237, 232, 220, 0.65)', fontSize: '11px' }}>Inspect Depth Map</span>
                      <div style={{ display: 'flex', backgroundColor: 'rgba(12, 11, 10, 0.6)', padding: '3px', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.06)' }}>
                        {[
                          { val: 0, label: 'Off' },
                          { val: 1, label: 'Split' },
                          { val: 2, label: 'Heatmap' },
                        ].map((opt) => {
                          const active = (telemetry.depthDebug ?? 0) === opt.val;
                          return (
                            <button
                              key={opt.val}
                              onClick={() => onTelemetryChange('depthDebug', opt.val)}
                              style={{
                                padding: '4px 9px',
                                borderRadius: '9999px',
                                fontSize: '10px',
                                fontWeight: active ? 600 : 500,
                                border: 'none',
                                cursor: 'pointer',
                                backgroundColor: active ? '#f0e6d2' : 'transparent',
                                color: active ? '#181614' : 'rgba(237, 232, 220, 0.64)',
                                transition: 'all 0.18s ease',
                              }}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                {(isWideViewport || (sceneAspect < 1.15 && viewportAspect >= 0.95)) && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px', gap: '6px' }}>
                    <span style={{ color: 'rgba(237, 232, 220, 0.65)', fontSize: '11px', whiteSpace: 'nowrap' }}>Desktop Framing</span>
                    <div style={{ display: 'flex', backgroundColor: 'rgba(12, 11, 10, 0.6)', padding: '3px', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.06)' }}>
                      {(sceneAspect < 1.15
                        ? [
                            { val: 'contain-blur', label: 'Cinema Fit' },
                            { val: 'smart-crop', label: 'Smart Pan' },
                            { val: 'wide-stage', label: 'Wide Stage' },
                          ]
                        : [
                            { val: 'smart-crop', label: 'Smart Crop' },
                            { val: 'contain-blur', label: 'Cinema Fit' },
                          ]
                      ).map((opt) => {
                        const active = (telemetry.desktopMode || (sceneAspect < 0.88 ? 'contain-blur' : 'smart-crop')) === opt.val;
                        return (
                          <button
                            key={opt.val}
                            onClick={() => onTelemetryChange('desktopMode', opt.val)}
                            style={{
                              padding: '4px 8px',
                              borderRadius: '9999px',
                              fontSize: '10px',
                              fontWeight: active ? 600 : 500,
                              border: 'none',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              backgroundColor: active ? '#f0e6d2' : 'transparent',
                              color: active ? '#181614' : 'rgba(237, 232, 220, 0.64)',
                              transition: 'all 0.18s ease',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {(isNarrowViewport || sceneAspect >= 0.88) && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px', gap: '6px' }}>
                    <span style={{ color: 'rgba(237, 232, 220, 0.65)', fontSize: '11px', whiteSpace: 'nowrap' }}>Mobile Framing</span>
                    <div style={{ display: 'flex', backgroundColor: 'rgba(12, 11, 10, 0.6)', padding: '3px', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.06)' }}>
                      {[
                        { val: 'smart-crop', label: 'Smart Crop' },
                        { val: 'contain-blur', label: 'Cinema Fit' },
                      ].map((opt) => {
                        const active = (telemetry.mobileMode || 'smart-crop') === opt.val;
                        return (
                          <button
                            key={opt.val}
                            onClick={() => onTelemetryChange('mobileMode', opt.val)}
                            style={{
                              padding: '4px 9px',
                              borderRadius: '9999px',
                              fontSize: '10px',
                              fontWeight: active ? 600 : 500,
                              border: 'none',
                              cursor: 'pointer',
                              whiteSpace: 'nowrap',
                              backgroundColor: active ? '#f0e6d2' : 'transparent',
                              color: active ? '#181614' : 'rgba(237, 232, 220, 0.64)',
                              transition: 'all 0.18s ease',
                            }}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: '2px' }}>
                  <span style={{ color: 'rgba(237, 232, 220, 0.65)', fontSize: '11px' }}>Texture Filter</span>
                  <div style={{ display: 'flex', backgroundColor: 'rgba(12, 11, 10, 0.6)', padding: '3px', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.06)' }}>
                    {[
                      { val: false, label: 'Crisp' },
                      { val: true, label: 'Smooth' },
                    ].map((opt) => {
                      const active = Boolean(telemetry.smoothing) === opt.val;
                      return (
                        <button
                          key={String(opt.val)}
                          onClick={() => onTelemetryChange('smoothing', opt.val)}
                          style={{
                            padding: '4px 11px',
                            borderRadius: '9999px',
                            fontSize: '10px',
                            fontWeight: active ? 600 : 500,
                            border: 'none',
                            cursor: 'pointer',
                            backgroundColor: active ? '#f0e6d2' : 'transparent',
                            color: active ? '#181614' : 'rgba(237, 232, 220, 0.64)',
                            transition: 'all 0.18s ease',
                          }}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'layers' && (
              <div className="phud-scroll" style={{ maxHeight: 'min(40dvh, 268px)', display: 'flex', flexDirection: 'column', gap: '7px', paddingRight: '4px' }}>
                {layers
                  .slice()
                  .reverse()
                  .map((l, dispIdx) => {
                    const isVisible = l.visible !== false;
                    const origIdx = layers.length - 1 - dispIdx;
                    const updateLayerProp = (prop, val) => {
                      const next = layers.map((item, idx) => (idx === origIdx ? { ...item, [prop]: val } : item));
                      onUpdateLayers?.(next);
                    };

                    return (
                      <div
                        key={l.file || dispIdx}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px',
                          padding: '9px 11px',
                          borderRadius: '14px',
                          backgroundColor: 'rgba(255, 255, 255, 0.035)',
                          border: '1px solid rgba(240, 230, 210, 0.08)',
                          opacity: isVisible ? 1 : 0.45,
                          transition: 'opacity 0.18s ease',
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px' }}>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontSize: '11px', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: '#ede8dc' }}>
                              {l.file || `Layer ${dispIdx}`}
                            </div>
                            <div style={{ fontSize: '9px', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: 'rgba(240, 230, 210, 0.62)', marginTop: '1px', display: 'flex', flexWrap: 'wrap', gap: '5px', alignItems: 'center' }}>
                              <span>Z={Number(l.z ?? 0).toFixed(1)} · {l.materialRole || 'RIGID_STATIC'}{l.scale && Math.abs(l.scale - 1) > 0.01 ? ` · ×${Number(l.scale).toFixed(2)}` : ''}</span>
                              {l.depthMapUrl && (() => {
                                const st = depthStatusMap[origIdx];
                                if (st?.state === 'loaded') {
                                  return <span style={{ color: '#86efac', fontWeight: 600 }}>Depth ✓ {st.width}×{st.height}</span>;
                                }
                                if (st?.state === 'error') {
                                  return <span style={{ color: '#fca5a5', fontWeight: 600 }}>Depth ✗ Error</span>;
                                }
                                return <span style={{ color: '#fde68a' }}>Depth Loading…</span>;
                              })()}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: '4px', alignItems: 'center' }}>
                            <button
                              onClick={() => setOpenStageFile((prev) => (prev === (l.file || String(origIdx)) ? null : (l.file || String(origIdx))))}
                              style={{
                                ...miniBtnStyle,
                                width: 'auto',
                                padding: '0 7px',
                                fontSize: '9px',
                                fontWeight: 600,
                                backgroundColor: openStageFile === (l.file || String(origIdx)) ? '#f0e6d2' : 'rgba(255,255,255,0.06)',
                                color: openStageFile === (l.file || String(origIdx)) ? '#181614' : 'rgba(237, 232, 220, 0.72)',
                              }}
                              title="Toggle Stage Position, Scale & Float"
                            >
                              Stage
                            </button>
                            <button onClick={() => moveLayerOrder(dispIdx, -1)} disabled={dispIdx === 0} style={{ ...miniBtnStyle, opacity: dispIdx === 0 ? 0.35 : 1 }} title="Bring Forward">
                              <IconChevronUp />
                            </button>
                            <button onClick={() => moveLayerOrder(dispIdx, 1)} disabled={dispIdx === layers.length - 1} style={{ ...miniBtnStyle, opacity: dispIdx === layers.length - 1 ? 0.35 : 1 }} title="Send Backward">
                              <IconChevronDown />
                            </button>
                            <button onClick={() => toggleLayerVisibility(dispIdx)} style={miniBtnStyle} title={isVisible ? 'Hide Layer' : 'Show Layer'}>
                              {isVisible ? <IconEye /> : <IconEyeOff />}
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                          <SliderRow
                            compact
                            label="Z"
                            valueLabel={Number(l.z ?? 0).toFixed(1)}
                            min={0}
                            max={50}
                            step={0.5}
                            value={l.z ?? 0}
                            onPointerDown={pauseOnSlider}
                            onChange={(v) => updateLayerProp('z', v)}
                          />
                          {l.materialRole === 'FLUID_AMBIENT' || (l.driftSpeed || 0) > 0 ? (
                            <SliderRow
                              compact
                              label="Drift"
                              valueLabel={Number(l.driftSpeed ?? 0).toFixed(3)}
                              min={0}
                              max={0.1}
                              step={0.005}
                              value={l.driftSpeed ?? 0}
                              onPointerDown={pauseOnSlider}
                              onChange={(v) => updateLayerProp('driftSpeed', v)}
                            />
                          ) : (
                            <SliderRow
                              compact
                              label="Wiggle"
                              valueLabel={Number(l.wiggle ?? 0).toFixed(2)}
                              min={0}
                              max={1.5}
                              step={0.05}
                              value={l.wiggle ?? 0}
                              onPointerDown={pauseOnSlider}
                              onChange={(v) => updateLayerProp('wiggle', v)}
                            />
                          )}
                        </div>

                        {openStageFile === (l.file || String(origIdx)) && (
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', paddingTop: '6px', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                            <SliderRow
                              compact
                              label="Scale"
                              valueLabel={Number(l.scale ?? 1).toFixed(2)}
                              min={0.25}
                              max={1.6}
                              step={0.02}
                              value={l.scale ?? 1}
                              onPointerDown={pauseOnSlider}
                              onChange={(v) => updateLayerProp('scale', v)}
                            />
                            <SliderRow
                              compact
                              label="Float"
                              valueLabel={Number(l.floatAmp ?? 0).toFixed(3)}
                              min={0}
                              max={0.05}
                              step={0.002}
                              value={l.floatAmp ?? 0}
                              onPointerDown={pauseOnSlider}
                              onChange={(v) => updateLayerProp('floatAmp', v)}
                            />
                            <SliderRow
                              compact
                              label="Offset X"
                              valueLabel={Number(l.offsetX ?? 0).toFixed(2)}
                              min={-0.45}
                              max={0.45}
                              step={0.01}
                              value={l.offsetX ?? 0}
                              onPointerDown={pauseOnSlider}
                              onChange={(v) => updateLayerProp('offsetX', v)}
                            />
                            <SliderRow
                              compact
                              label="Offset Y"
                              valueLabel={Number(l.offsetY ?? 0).toFixed(2)}
                              min={-0.45}
                              max={0.45}
                              step={0.01}
                              value={l.offsetY ?? 0}
                              onPointerDown={pauseOnSlider}
                              onChange={(v) => updateLayerProp('offsetY', v)}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            )}

            {activeTab === 'notes' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: '1 1 auto', minHeight: 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: 'rgba(237, 232, 220, 0.65)', fontSize: '11px' }}>Click canvas to pin critique</span>
                  <button
                    onClick={() => setIsPinMode(!isPinMode)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '5px 11px',
                      borderRadius: '9999px',
                      fontSize: '11px',
                      fontWeight: 600,
                      border: isPinMode ? '1px solid #f0e6d2' : '1px solid rgba(240, 230, 210, 0.14)',
                      cursor: 'pointer',
                      backgroundColor: isPinMode ? '#f0e6d2' : 'rgba(255, 255, 255, 0.05)',
                      color: isPinMode ? '#181614' : '#ede8dc',
                      transition: 'all 0.18s ease',
                    }}
                  >
                    <IconPin />
                    <span>{isPinMode ? 'Pinning Active' : 'Enable Pin Tool'}</span>
                  </button>
                </div>

                {pendingPin && (
                  <div style={{ backgroundColor: 'rgba(12, 11, 10, 0.6)', padding: '10px', borderRadius: '14px', border: '1px solid rgba(240, 230, 210, 0.2)', display: 'flex', flexDirection: 'column', gap: '7px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '10px', color: '#f0e6d2', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                      <span>Pinned Coord</span>
                      <span>({pendingPin.x}, {pendingPin.y})</span>
                    </div>
                    <textarea
                      rows={2}
                      maxLength={500}
                      placeholder="Describe tweak (e.g., 'Keep roof rigid')"
                      value={noteText}
                      onFocus={() => onInteractionPauseChange?.(true)}
                      onBlur={() => onInteractionPauseChange?.(false)}
                      onChange={(e) => setNoteText(e.target.value)}
                      style={{ width: '100%', boxSizing: 'border-box', backgroundColor: 'rgba(255,255,255,0.04)', border: '1px solid rgba(240,230,210,0.12)', borderRadius: '10px', padding: '7px 9px', color: '#ede8dc', fontSize: '11px', resize: 'none', outline: 'none' }}
                    />
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button onClick={handleCreateNote} style={{ flex: 1, padding: '6px', backgroundColor: '#f0e6d2', color: '#181614', fontWeight: 600, border: 'none', borderRadius: '9999px', cursor: 'pointer', fontSize: '11px' }}>
                        Save Pin
                      </button>
                      <button onClick={() => setPendingPin(null)} style={{ padding: '6px 12px', backgroundColor: 'rgba(255,255,255,0.06)', color: 'rgba(237,232,220,0.72)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '9999px', cursor: 'pointer', fontSize: '11px' }}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="phud-scroll" style={{ maxHeight: 'min(24dvh, 140px)', display: 'flex', flexDirection: 'column', gap: '5px', paddingRight: '4px' }}>
                  {notes.length === 0 && !pendingPin && (
                    <p style={{ color: 'rgba(237, 232, 220, 0.45)', fontStyle: 'italic', fontSize: '11px', textAlign: 'center', margin: '12px 0' }}>
                      No critique notes yet.
                    </p>
                  )}
                  {notes.map((n) => (
                    <div key={n.id} style={{ backgroundColor: 'rgba(255, 255, 255, 0.04)', border: '1px solid rgba(240, 230, 210, 0.08)', padding: '7px 10px', borderRadius: '12px', fontSize: '11px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#ede8dc' }}>
                        <IconPin />
                        <span>{n.text}</span>
                      </div>
                      <div style={{ fontSize: '9px', color: 'rgba(237, 232, 220, 0.48)', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', marginTop: '3px', paddingLeft: '19px' }}>
                        ({n.x}, {n.y})
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ marginTop: '12px', paddingTop: '10px', borderTop: '1px solid rgba(240, 230, 210, 0.08)', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  onClick={handleSaveAndSync}
                  style={{
                    flex: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                    padding: '8px 12px',
                    backgroundColor: '#f0e6d2',
                    color: '#181614',
                    fontWeight: 600,
                    borderRadius: '9999px',
                    border: 'none',
                    cursor: 'pointer',
                    fontSize: '11px',
                  }}
                >
                  <IconSave />
                  <span>Save & Sync</span>
                </button>
                {onRecordLoop && (
                  <button
                    onClick={onRecordLoop}
                    disabled={isRecording}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '5px',
                      padding: '8px 12px',
                      backgroundColor: isRecording ? 'rgba(239, 68, 68, 0.24)' : 'rgba(255, 255, 255, 0.06)',
                      color: isRecording ? '#fca5a5' : '#ede8dc',
                      fontWeight: 500,
                      borderRadius: '9999px',
                      border: isRecording ? '1px solid rgba(248, 113, 113, 0.35)' : '1px solid rgba(240, 230, 210, 0.12)',
                      cursor: isRecording ? 'wait' : 'pointer',
                      fontSize: '11px',
                    }}
                    title="Record 5s Seamless Loop (.webm)"
                  >
                    <IconVideo />
                    <span>{isRecording ? 'Recording...' : '5s Loop'}</span>
                  </button>
                )}
              </div>
              <button
                onClick={handleFinalizeExport}
                style={{
                  width: '100%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                  padding: '7px 12px',
                  backgroundColor: 'rgba(255, 255, 255, 0.04)',
                  color: '#f0e6d2',
                  fontWeight: 500,
                  borderRadius: '9999px',
                  border: '1px solid rgba(240, 230, 210, 0.12)',
                  cursor: 'pointer',
                  fontSize: '11px',
                }}
              >
                <IconExport />
                <span>Finalize & Clean Export</span>
              </button>
            </div>

            {syncStatus && (
              <div style={{ marginTop: '7px', textAlign: 'center', fontSize: '10px', color: '#f0e6d2', opacity: 0.8, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' }}>
                {syncStatus}
              </div>
            )}
          </div>
        )}

        <div
          style={{
            pointerEvents: 'auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexWrap: 'wrap',
            maxWidth: 'calc(100vw - 20px)',
            gap: '6px',
            padding: '5px 7px',
            backgroundColor: 'rgba(28, 26, 24, 0.78)',
            backdropFilter: 'blur(20px)',
            WebkitBackdropFilter: 'blur(20px)',
            border: '1px solid rgba(240, 230, 210, 0.16)',
            borderRadius: '9999px',
            boxShadow: '0 14px 32px rgba(0, 0, 0, 0.42)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', backgroundColor: 'rgba(14,13,12,0.55)', padding: '3px', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.06)' }}>
            {[
              { id: 'low', label: 'Low', scale: 0.65 },
              { id: 'medium', label: 'Medium', scale: 1.0 },
              { id: 'high', label: 'High', scale: 1.65 },
            ].map((mode) => {
              const active = profile === mode.id;
              return (
                <button
                  key={mode.id}
                  onClick={() => {
                    onTelemetryChange('motionProfile', mode.id);
                    onTelemetryChange('parallaxScale', mode.scale);
                  }}
                  style={{
                    border: 'none',
                    outline: 'none',
                    padding: '6px 13px',
                    borderRadius: '9999px',
                    fontSize: '12px',
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                    backgroundColor: active ? '#f0e6d2' : 'transparent',
                    color: active ? '#1c1a17' : 'rgba(237,232,220,0.68)',
                    transition: 'all 0.2s ease',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>

          <button
            onClick={() => onTelemetryChange('ambientEnabled', !ambientOn)}
            title="Toggle Wind & Cloud Motion"
            style={{
              ...pillIconStyle,
              backgroundColor: ambientOn ? 'rgba(240,230,210,0.18)' : 'rgba(255,255,255,0.05)',
              color: ambientOn ? '#f0e6d2' : 'rgba(237,232,220,0.5)',
              borderColor: ambientOn ? 'rgba(240,230,210,0.32)' : 'rgba(255,255,255,0.08)',
            }}
          >
            <IconWind />
          </button>

          {needsGyroPermission && (
            <button
              onClick={onRequestGyroPermission}
              title="Enable Device Gyroscope Tilt"
              style={{
                ...pillIconStyle,
                backgroundColor: 'rgba(240, 230, 210, 0.16)',
                color: '#f0e6d2',
                borderColor: 'rgba(240, 230, 210, 0.3)',
              }}
            >
              <IconPhone />
            </button>
          )}

          <button
            onClick={() => setDrawerOpen(!drawerOpen)}
            title="Open Parallax Studio Tweaks"
            style={{
              ...pillIconStyle,
              width: 'auto',
              padding: '0 13px',
              borderRadius: '9999px',
              fontSize: '11px',
              fontWeight: 600,
              gap: '6px',
              backgroundColor: drawerOpen ? '#f0e6d2' : 'rgba(255,255,255,0.06)',
              color: drawerOpen ? '#181614' : '#f0e6d2',
              borderColor: drawerOpen ? '#f0e6d2' : 'rgba(240,230,210,0.12)',
            }}
          >
            <IconSliders />
            <span>Studio</span>
            {notes.length > 0 && <span style={{ fontSize: '10px', opacity: 0.75 }}>({notes.length})</span>}
          </button>
        </div>
      </div>

      {exportModalCode && (
        <div
          id="parallax-export-modal"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 10001,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            backdropFilter: 'blur(10px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          }}
        >
          <div
            style={{
              width: '720px',
              maxWidth: '100%',
              maxHeight: '85vh',
              backgroundColor: 'rgba(20, 18, 16, 0.96)',
              color: '#ede8dc',
              borderRadius: '22px',
              border: '1px solid rgba(240, 230, 210, 0.16)',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              boxShadow: '0 24px 60px rgba(0, 0, 0, 0.72)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '14px', fontWeight: 600, color: '#f0e6d2', display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <BrandMark />
                  <span>Clean Production Export (ParallaxBackground.jsx)</span>
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '11px', color: 'rgba(237, 232, 220, 0.6)' }}>
                  Zero Studio HUD, zero telemetry scaffolding, and your tuned settings baked directly in.
                </p>
              </div>
              <button
                onClick={() => {
                  setExportModalCode(null);
                  if (finalizedSaved) onFinalize?.();
                }}
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '9999px',
                  border: '1px solid rgba(240,230,210,0.12)',
                  backgroundColor: 'rgba(255,255,255,0.04)',
                  color: 'rgba(237,232,220,0.7)',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <IconClose />
              </button>
            </div>
            <pre
              className="phud-scroll"
              style={{
                flex: 1,
                margin: 0,
                padding: '14px',
                backgroundColor: '#0c0b0a',
                borderRadius: '14px',
                border: '1px solid rgba(240, 230, 210, 0.1)',
                overflow: 'auto',
                fontSize: '11px',
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                color: '#d6d1c7',
              }}
            >
              {exportModalCode}
            </pre>
            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
              <button
                onClick={handleCopyCode}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 16px',
                  borderRadius: '9999px',
                  border: '1px solid rgba(240, 230, 210, 0.15)',
                  backgroundColor: 'rgba(255, 255, 255, 0.06)',
                  color: '#f0e6d2',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: 500,
                }}
              >
                {copied ? <IconCheck /> : <IconCopy />}
                <span>{copied ? 'Copied' : 'Copy Code'}</span>
              </button>
              <button
                onClick={handleDownloadCleanFile}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '8px 16px',
                  borderRadius: '9999px',
                  border: 'none',
                  backgroundColor: '#f0e6d2',
                  color: '#181614',
                  cursor: 'pointer',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                <IconDownload />
                <span>Download ParallaxBackground.jsx</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function SliderRow({ label, valueLabel, min, max, step, value, onPointerDown, onChange, compact = false }) {
  const trackRef = useRef(null);

  const commitClientX = useCallback(
    (clientX) => {
      const el = trackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
      const raw = min + ratio * (max - min);
      const stepped = Math.round((raw - min) / step) * step + min;
      const clamped = Math.min(max, Math.max(min, Number(stepped.toFixed(6))));
      onChange(clamped);
    },
    [min, max, step, onChange]
  );

  const handleTrackPointerDown = (e) => {
    e.preventDefault();
    onPointerDown?.();
    commitClientX(e.clientX);
    const onMove = (ev) => commitClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(max, Number((value + step).toFixed(6))));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(min, Number((value - step).toFixed(6))));
    }
  };

  const pct = Math.min(100, Math.max(0, ((value - min) / Math.max(1e-6, max - min)) * 100));

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', color: 'rgba(237, 232, 220, 0.72)', fontSize: compact ? '10px' : '11px', marginBottom: compact ? '5px' : '6px' }}>
        <span>{label}</span>
        <span style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', color: '#f0e6d2', fontSize: compact ? '10px' : '11px' }}>
          {valueLabel}
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onKeyDown={handleKeyDown}
        onPointerDown={handleTrackPointerDown}
        style={{
          position: 'relative',
          height: '14px',
          display: 'flex',
          alignItems: 'center',
          cursor: 'pointer',
          touchAction: 'none',
          outline: 'none',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: compact ? '3px' : '4px',
            borderRadius: '9999px',
            backgroundColor: 'rgba(240, 230, 210, 0.14)',
          }}
        >
          <div
            style={{
              width: `${pct}%`,
              height: '100%',
              borderRadius: '9999px',
              backgroundColor: '#f0e6d2',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: `${pct}%`,
              transform: 'translate(-50%, -50%)',
              width: compact ? '10px' : '12px',
              height: compact ? '10px' : '12px',
              borderRadius: '9999px',
              backgroundColor: '#f0e6d2',
              border: '2px solid #181614',
              boxShadow: '0 1px 6px rgba(0, 0, 0, 0.55)',
            }}
          />
        </div>
      </div>
    </div>
  );
}

const miniBtnStyle = {
  backgroundColor: 'rgba(255, 255, 255, 0.06)',
  color: '#ede8dc',
  border: '1px solid rgba(240, 230, 210, 0.1)',
  borderRadius: '9999px',
  width: '22px',
  height: '22px',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  padding: 0,
};

const pillIconStyle = {
  border: '1px solid rgba(255, 255, 255, 0.08)',
  outline: 'none',
  height: '32px',
  width: '32px',
  borderRadius: '9999px',
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  transition: 'all 0.18s ease',
};
