/** Shared vocabulary for live camera / screen visual context in Diya voice. */

export type LiveVisualSource = 'camera' | 'screen';

export type LiveVisualStatus = 'off' | 'requesting' | 'live' | 'error';

export type LiveVisualErrorCode = 'denied' | 'unavailable' | 'unsupported' | 'failed';

export interface LiveVisualFrame {
  id: string;
  source: LiveVisualSource;
  dataUrl: string;
  mimeType: string;
  width: number;
  height: number;
  capturedAt: number;
}

export interface LiveVisualSourceState {
  status: LiveVisualStatus;
  error: LiveVisualErrorCode | null;
  frame: LiveVisualFrame | null;
}

export interface LiveVisualError {
  source: LiveVisualSource;
  code: LiveVisualErrorCode;
}

/** One frame as sent to `POST /api/voice/live/turn`. */
export interface LiveVisualAttachmentFrame {
  image: string;
  mimeType: string;
  source: LiveVisualSource;
}

/** Frames + sources captured at the moment a voice turn is submitted. */
export interface LiveVisualAttachment {
  frames: LiveVisualAttachmentFrame[];
  sources: LiveVisualSource[];
}
