import { useState, useEffect, useRef, useCallback } from 'react';
import { MathUtils } from 'three';

/**
 * Universal Hardware Gyroscope Controller v4.0
 * - Supports `mode`: 'auto' (Android auto-attach + iOS opt-in), 'opt-in' (explicit tap on all touch devices), or 'off'.
 * - Merges iOS 13+ user-gesture gating, Android Chrome deviceorientationabsolute fallback,
 *   desktop/non-touch suppression, leak-free cleanup via ref, and zero-rerender mutable coordsRef.
 */
export function useGyroscope({ mode = 'auto' } = {}) {
  const [gyroActive, setGyroActive] = useState(false);
  const [needsPermission, setNeedsPermission] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);
  const coordsRef = useRef({ x: 0, y: 0, active: false });
  const listenerRef = useRef(null);

  const isTouchDevice =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0);

  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const detachListeners = useCallback(() => {
    if (typeof window === 'undefined' || !listenerRef.current) return;
    window.removeEventListener('deviceorientation', listenerRef.current, true);
    window.removeEventListener('deviceorientationabsolute', listenerRef.current, true);
    listenerRef.current = null;
  }, []);

  const attachListeners = useCallback(() => {
    if (typeof window === 'undefined') return;
    detachListeners();

    const handleOrientation = (e) => {
      if (e.gamma === null || e.beta === null) return;
      coordsRef.current.active = true;
      setGyroActive(true);
      setErrorMsg(null);
      coordsRef.current.x = MathUtils.clamp(e.gamma / 30.0, -1.0, 1.0);
      coordsRef.current.y = MathUtils.clamp((e.beta - 45.0) / 30.0, -1.0, 1.0);
    };

    listenerRef.current = handleOrientation;
    window.addEventListener('deviceorientation', handleOrientation, true);
    window.addEventListener('deviceorientationabsolute', handleOrientation, true);
  }, [detachListeners]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isTouchDevice || mode === 'off') {
      setNeedsPermission(false);
      return;
    }

    const hasIosApi =
      isIOS &&
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function';

    if (hasIosApi || mode === 'opt-in') {
      setNeedsPermission(true);
    } else {
      attachListeners();
    }

    return () => {
      detachListeners();
    };
  }, [isIOS, isTouchDevice, mode, attachListeners, detachListeners]);

  const requestPermission = useCallback(async () => {
    setErrorMsg(null);
    if (mode === 'off') return;

    if (
      isIOS &&
      typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission === 'function'
    ) {
      try {
        const response = await DeviceOrientationEvent.requestPermission();
        if (response === 'granted') {
          setNeedsPermission(false);
          setGyroActive(true);
          attachListeners();
        } else {
          setErrorMsg('Permission denied on iOS Safari.');
        }
      } catch (err) {
        setErrorMsg(err.message || 'Sensor permission failed');
      }
      return;
    }

    setNeedsPermission(false);
    attachListeners();
  }, [isIOS, mode, attachListeners]);

  return {
    orientation: coordsRef,
    coordsRef,
    gyroActive,
    needsPermission,
    isTouchDevice,
    errorMsg,
    requestPermission,
    startGyro: requestPermission,
  };
}
