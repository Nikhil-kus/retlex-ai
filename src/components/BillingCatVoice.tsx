'use client';

import { useId, type ButtonHTMLAttributes } from 'react';
import { LoaderCircle, Mic } from 'lucide-react';
import styles from './BillingCatVoice.module.css';

type HoldControls = Pick<ButtonHTMLAttributes<HTMLButtonElement>,
  | 'onPointerDown' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture'
  | 'onContextMenu' | 'onTouchStart' | 'onTouchMove' | 'onTouchEnd'
  | 'onKeyDown' | 'onKeyUp' | 'onBlur'
>;

type Props = {
  controls: HoldControls;
  isListening: boolean;
  isProcessing?: boolean;
  hindiMode: boolean;
};

export default function BillingCatVoice({ controls, isListening, isProcessing, hindiMode }: Props) {
  const hintId = useId();
  const state = isListening ? 'listening' : isProcessing ? 'processing' : 'idle';
  const title = isListening
    ? (hindiMode ? 'सुन रहे हैं…' : 'Listening…')
    : isProcessing
      ? (hindiMode ? 'ऑर्डर प्रोसेस हो रहा है…' : 'Processing order…')
      : (hindiMode ? 'दबाकर बोलें' : 'Hold to speak');
  const hint = isListening
    ? (hindiMode ? 'पूरा करने के लिए छोड़ें' : 'Release to finish')
    : isProcessing
      ? (hindiMode ? 'आवाज़ से प्रोडक्ट पहचान रहे हैं' : 'Matching spoken products')
      : (hindiMode ? 'बटन या Space / Enter दबाकर रखें' : 'Hold button or Space / Enter');

  return (
    <div className="shrink-0">
      <button
        {...controls}
        type="button"
        aria-label={hindiMode ? 'ऑर्डर बोलने के लिए दबाए रखें। रोकने के लिए छोड़ें।' : 'Hold to speak order. Release to stop.'}
        aria-describedby={hintId}
        aria-pressed={isListening}
        data-state={state}
        className={styles.button}
      >
        {state === 'processing'
          ? <LoaderCircle className="shrink-0 motion-safe:animate-spin" size={17} aria-hidden="true" />
          : <Mic className="shrink-0" size={17} aria-hidden="true" />}
        <span>{title}</span>
      </button>
      <span id={hintId} className="sr-only" role="status">{hint}</span>
    </div>
  );
}
