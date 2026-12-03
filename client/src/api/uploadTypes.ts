/**
 * File types the server accepts (mirrors server/src/lib/fileTypes.ts). Used for the file
 * picker's `accept` filter; the server remains the authority and validates content.
 */
export const ALLOWED_UPLOAD_ACCEPT = '.pdf,.png,.jpg,.jpeg,.docx,.xlsx,.pptx,.txt,.md';
export const ALLOWED_UPLOAD_HINT =
  'PDF, Word, Excel, PowerPoint, PNG, JPG, TXT or Markdown · up to 25 MB';
