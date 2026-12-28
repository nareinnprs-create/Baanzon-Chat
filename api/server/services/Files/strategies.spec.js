jest.mock('@librechat/api', () => {
  const noop = jest.fn(async () => undefined);
  return {
    getS3URL: noop,
    saveURLToS3WithMetadata: noop,
    ImageService: jest.fn(() => ({
      uploadImage: noop,
      prepareImageURL: noop,
      processAvatar: noop,
    })),
    parseDocument: noop,
    uploadFileToS3: noop,
    saveBufferToS3: noop,
    getS3FileStream: noop,
    getS3DownloadURL: noop,
    deleteFileFromS3: noop,
    getCloudFrontURL: noop,
    uploadMistralOCR: noop,
    saveURLToCloudFrontWithMetadata: noop,
    uploadAzureMistralOCR: noop,
    uploadFileToCloudFront: noop,
    saveBufferToCloudFront: noop,
    getCloudFrontFileStream: noop,
    getCloudFrontDownloadURL: noop,
    deleteFileFromCloudFront: noop,
    uploadGoogleVertexMistralOCR: noop,
    isCloudFrontUrlSigningEnabled: jest.fn(() => false),
    saveBufferToAzure: noop,
    saveURLToAzure: noop,
    getAzureURL: noop,
    deleteFileFromAzure: noop,
    uploadFileToAzure: noop,
    getAzureFileStream: noop,
    uploadImageToAzure: noop,
    prepareAzureImageURL: noop,
    processAzureAvatar: noop,
  };
});

jest.mock('~/server/services/Files/pdfOcr', () => jest.fn());
jest.mock('~/server/services/Files/Firebase', () => ({
  getFirebaseURL: jest.fn(),
  prepareImageURL: jest.fn(),
  saveURLToFirebase: jest.fn(),
  deleteFirebaseFile: jest.fn(),
  saveBufferToFirebase: jest.fn(),
  uploadFileToFirebase: jest.fn(),
  uploadImageToFirebase: jest.fn(),
  processFirebaseAvatar: jest.fn(),
  getFirebaseFileStream: jest.fn(),
}));
jest.mock('~/server/services/Files/Local', () => ({
  uploadLocalFile: jest.fn(),
  getLocalFileURL: jest.fn(),
  saveFileFromURL: jest.fn(),
  saveLocalBuffer: jest.fn(),
  deleteLocalFile: jest.fn(),
  uploadLocalImage: jest.fn(),
  prepareImagesLocal: jest.fn(),
  processLocalAvatar: jest.fn(),
  getLocalFileStream: jest.fn(),
}));
jest.mock('~/server/services/Files/images/resize', () => ({ resizeImageBuffer: jest.fn() }));
jest.mock('~/models', () => ({ updateUser: jest.fn(), updateFile: jest.fn() }));
jest.mock('~/server/services/Files/Azure', () => ({
  saveBufferToAzure: jest.fn(),
  saveURLToAzure: jest.fn(),
  getAzureURL: jest.fn(),
  deleteFileFromAzure: jest.fn(),
  uploadFileToAzure: jest.fn(),
  getAzureFileStream: jest.fn(),
  uploadImageToAzure: jest.fn(),
  prepareAzureImageURL: jest.fn(),
  processAzureAvatar: jest.fn(),
}));
jest.mock('~/server/services/Files/OpenAI', () => ({
  uploadOpenAIFile: jest.fn(),
  deleteOpenAIFile: jest.fn(),
  getOpenAIFileStream: jest.fn(),
}));
jest.mock('~/server/services/Files/Code', () => ({
  deleteCodeEnvFile: jest.fn(),
  getCodeOutputDownloadStream: jest.fn(),
  uploadCodeEnvFile: jest.fn(),
}));
jest.mock('~/server/services/Files/VectorDB', () => ({
  uploadVectors: jest.fn(),
  deleteVectors: jest.fn(),
}));

const { FileSources } = require('librechat-data-provider');
const { getStrategyFunctions } = require('./strategies');

describe('storage strategy delete/encode coverage', () => {
  it.each([
    FileSources.mistral_ocr,
    FileSources.azure_mistral_ocr,
    FileSources.vertexai_mistral_ocr,
    FileSources.document_parser,
  ])('provides a safe no-op deleteFile for transient source %s', async (source) => {
    const strategy = getStrategyFunctions(source);
    expect(typeof strategy.deleteFile).toBe('function');
    await expect(strategy.deleteFile({}, { file_id: 'f1' })).resolves.toBeUndefined();
  });

  it.each([
    FileSources.vectordb,
    FileSources.openai,
    FileSources.execute_code,
    FileSources.mistral_ocr,
    FileSources.document_parser,
  ])('rejects image encoding with an explicit error for %s', async (source) => {
    const strategy = getStrategyFunctions(source);
    await expect(strategy.prepareImagePayload({}, {})).rejects.toMatchObject({
      code: 'ENCODING_NOT_SUPPORTED',
      message: expect.stringContaining('Image encoding is not supported'),
    });
  });

  it('passes sign:true to CloudFront builders only when URL signing is enabled', async () => {
    const api = require('@librechat/api');
    api.isCloudFrontUrlSigningEnabled.mockReturnValue(true);
    const strategy = getStrategyFunctions(FileSources.cloudfront);
    await strategy.getFileURL({ userId: 'u1', fileName: 'a.png' });
    expect(api.getCloudFrontURL).toHaveBeenLastCalledWith(
      expect.objectContaining({ sign: true }),
    );
    api.isCloudFrontUrlSigningEnabled.mockReturnValue(false);
    await strategy.getFileURL({ userId: 'u1', fileName: 'a.png' });
    expect(api.getCloudFrontURL).toHaveBeenLastCalledWith(
      expect.objectContaining({ sign: false }),
    );
  });
});
