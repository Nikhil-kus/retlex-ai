export type RecognitionProvider = 'browser' | 'vosk' | 'gnani' | 'android';
export type TranscriptEvent = {
  provider: RecognitionProvider;
  text: string;
  utteranceId: string;
  billId: string;
  phase: 'partial' | 'final';
  segmentId?: string;
  alternatives?: readonly { text: string; confidence?: number }[];
};
