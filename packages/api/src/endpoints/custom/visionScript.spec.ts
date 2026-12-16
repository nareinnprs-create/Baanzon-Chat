import { SCRIPT_QUESTION, isTranscriptionRequest, isUnsupportedScript } from './visionScript';

describe('visionScript', () => {
  it('names the scripts no model reads as unsupported', () => {
    expect(isUnsupportedScript('Ol Chiki')).toBe(true);
    expect(isUnsupportedScript('Meitei Mayek')).toBe(true);
    expect(isUnsupportedScript('Meetei Mayek')).toBe(true);
    expect(isUnsupportedScript('Unknown')).toBe(true);
    expect(isUnsupportedScript('')).toBe(true);
  });

  it('lets the scripts the reader handles through', () => {
    expect(isUnsupportedScript('Tamil.')).toBe(false);
    expect(isUnsupportedScript('Gujarati')).toBe(false);
    expect(isUnsupportedScript('Devanagari')).toBe(false);
    expect(isUnsupportedScript('Latin')).toBe(false);
  });

  it('detects transcription intent without matching ordinary questions', () => {
    expect(isTranscriptionRequest('Transcribe the text in this image exactly as written.')).toBe(
      true,
    );
    expect(isTranscriptionRequest('What does this say?')).toBe(true);
    expect(isTranscriptionRequest('Read the text on the sign')).toBe(true);
    expect(isTranscriptionRequest('Describe this photo of a sunset')).toBe(false);
  });

  it('asks for a script name from a closed list', () => {
    expect(SCRIPT_QUESTION).toContain('Ol Chiki');
    expect(SCRIPT_QUESTION).toContain('Meitei Mayek');
    expect(SCRIPT_QUESTION).toContain('name only');
  });
});
