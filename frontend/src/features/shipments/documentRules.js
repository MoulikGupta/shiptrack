import { formatFileSize } from '../../utils/format';

// The same limits the server enforces (IMPLEMENTATION.md E-04). Checking here first only saves the
// user a wasted upload; the server still checks the type, the real file content and the size.
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENTS_PER_SHIPMENT = 20;
export const ALLOWED_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
// For the file picker: shows only these files by default.
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
// Document kinds (backend documents/fileRules.js): 'pod' = proof of delivery (A-12).
export const DOCUMENT_KINDS = Object.freeze({ GENERAL: 'general', POD: 'pod' });

/** @returns {string|null} what is wrong with the chosen file, or null when it may be uploaded */
export function checkFile(file) {
  if (!ALLOWED_TYPES.includes(file.type)) return 'Only PDF, JPEG or PNG files can be uploaded.';
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_FILE_BYTES) {
    return `This file is ${formatFileSize(file.size)}; the limit is ${formatFileSize(MAX_FILE_BYTES)}.`;
  }
  return null;
}
