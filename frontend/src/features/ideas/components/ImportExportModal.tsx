import React, { useState, useRef } from 'react';
import Button from 'features/common-ui/Button';
import Dialog from 'features/common-ui/Dialog';
import { useMutation } from '@apollo/client/react';
import { EXPORT_IDEAS, IMPORT_IDEAS, GET_IDEAS } from 'features/core/apollo/queries';
import { useMessage } from 'features/notifications/context/MessageContext';
import { logError, createLogger } from 'features/core/logError';
import { userFacingError } from "features/core/userFacingError";

const logger = createLogger('ImportExportModal');
const MAX_IMPORT_SIZE_BYTES = 25 * 1024 * 1024;
const SUPPORTED_IMPORT_EXTENSIONS = [
  '.json',
  '.csv',
  '.md',
  '.markdown',
  '.html',
  '.htm',
  '.txt',
  '.pdf',
  '.zip',
  '.tgz',
  '.tar.gz',
] as const;

const inferImportFormat = (fileName: string) => {
  const lowerName = fileName.toLowerCase();

  if (lowerName.endsWith('.tar.gz') || lowerName.endsWith('.tgz')) {
    return 'tgz';
  }
  if (lowerName.endsWith('.zip')) {
    return 'zip';
  }
  if (lowerName.endsWith('.markdown') || lowerName.endsWith('.md')) {
    return 'markdown';
  }
  if (lowerName.endsWith('.html') || lowerName.endsWith('.htm')) {
    return 'html';
  }
  if (lowerName.endsWith('.txt')) {
    return 'txt';
  }
  if (lowerName.endsWith('.pdf')) {
    return 'pdf';
  }
  if (lowerName.endsWith('.csv')) {
    return 'csv';
  }
  if (lowerName.endsWith('.json')) {
    return 'json';
  }

  return '';
};

interface ImportExportModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const ImportExportModal: React.FC<ImportExportModalProps> = ({ isOpen, onClose }) => {
  const [activeTab, setActiveTab] = useState<'import' | 'export'>('export');
  const [exportFormat, setExportFormat] = useState<'json' | 'csv' | 'markdown'>('json');
  const [isExporting, setIsExporting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { setMessage } = useMessage();

  const [exportIdeas] = useMutation(EXPORT_IDEAS, {
    refetchQueries: [{ query: GET_IDEAS }],
  });

  const [importIdeas] = useMutation(IMPORT_IDEAS, {
    refetchQueries: [{ query: GET_IDEAS }],
  });


  const handleExport = async () => {
    try {
      setIsExporting(true);
      const { data } = await exportIdeas({
        variables: { format: exportFormat },
      });

      if (data?.exportIdeas) {
        const { content, filename } = data.exportIdeas;
        
        // Decode base64 content (handle Unicode properly)
        const binaryString = atob(content);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        const decodedContent = new TextDecoder('utf-8').decode(bytes);
        
        // Create blob and download
        const blob = new Blob([decodedContent], {
          type: exportFormat === 'json' ? 'application/json' : 
                exportFormat === 'csv' ? 'text/csv' : 
                'text/markdown',
        });
        
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);

        setMessage(`Exported your ideas as ${exportFormat === "markdown" ? "Markdown" : exportFormat.toUpperCase()}.`, 'success');
        onClose();
      }
    } catch (error: any) {
      logger.error('Export error:', error);
      setMessage(userFacingError(error, "Couldn't export your ideas. Try again."), 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileSelect = (file: File) => {
    if (!SUPPORTED_IMPORT_EXTENSIONS.some((extension) => file.name.toLowerCase().endsWith(extension))) {
      setMessage(
        "That file type isn't supported. Upload a JSON, CSV, Markdown, HTML, TXT, PDF, ZIP or TGZ export.",
        'error'
      );
      return;
    }

    if (file.size > MAX_IMPORT_SIZE_BYTES) {
      setMessage("That file is over 25 MB. Choose a smaller export.", 'error');
      return;
    }

    setImportFile(file);
  };

  const handleImport = async () => {
    if (!importFile) {
      setMessage("Choose a file to import.", 'error');
      return;
    }

    try {
      setIsImporting(true);
      const fileFormat = inferImportFormat(importFile.name);
      if (!fileFormat) {
        throw new Error('Unsupported file type');
      }

      const reader = new FileReader();
      reader.onload = async (e) => {
        try {
          const arrayBuffer = e.target?.result as ArrayBuffer;
          const bytes = new Uint8Array(arrayBuffer);
          let binary = '';
          const chunkSize = 0x8000;

          for (let index = 0; index < bytes.length; index += chunkSize) {
            const chunk = bytes.slice(index, index + chunkSize);
            binary += String.fromCharCode(...chunk);
          }

          const base64Content = btoa(binary);

          const { data } = await importIdeas({
            variables: {
              fileContent: base64Content,
              fileFormat,
              filename: importFile.name,
            },
          });

          if (data?.importIdeas) {
            const { importedCount, skippedCount, errors } = data.importIdeas;
            
            const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
            let message =
              importedCount > 0
                ? `Imported ${plural(importedCount, 'idea')}.`
                : "No ideas found in that file. Check it's an export of your notes.";
            if (skippedCount > 0) {
              message += ` Skipped ${plural(skippedCount, 'note')} that ${skippedCount === 1 ? "wasn't an idea" : "weren't ideas"}.`;
            }
            if (errors.length > 0) {
              message += ` ${plural(errors.length, 'note')} couldn't be read.`;
              logger.warn('Import errors:', errors);
            }
            
            setMessage(message, importedCount > 0 ? 'success' : 'error');
            setImportFile(null);
            if (fileInputRef.current) {
              fileInputRef.current.value = '';
            }
            onClose();
          }
        } catch (error: any) {
          logger.error('Import error:', error);
          setMessage(userFacingError(error, "Couldn't import your ideas. Try again."), 'error');
        } finally {
          setIsImporting(false);
        }
      };

      reader.onerror = () => {
        setMessage("Couldn't read that file. Try exporting it again.", 'error');
        setIsImporting(false);
      };

      reader.readAsArrayBuffer(importFile);
    } catch (error: any) {
      logger.error('Import error:', error);
      setMessage(userFacingError(error, "Couldn't import your ideas. Try again."), 'error');
      setIsImporting(false);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  };

  const tab = (id: 'export' | 'import', label: string) => (
    <button
      type="button"
      role="tab"
      id={`ideas-${id}-tab`}
      aria-selected={activeTab === id}
      aria-controls={`ideas-${id}-panel`}
      tabIndex={activeTab === id ? 0 : -1}
      onClick={() => setActiveTab(id)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          const next = id === 'export' ? 'import' : 'export';
          setActiveTab(next);
          document.getElementById(`ideas-${next}-tab`)?.focus();
        }
      }}
      className={`min-h-11 flex-1 border-b-2 px-4 text-sm font-semibold ${
        activeTab === id ? 'border-[var(--text-primary)] text-theme-primary' : 'border-transparent text-theme-secondary hover:text-theme-primary'
      }`}
    >
      {label}
    </button>
  );

  return (
    <Dialog open={isOpen} onClose={onClose} title="Import and export ideas" size="wide" testId="import-export-dialog">
      <div role="tablist" aria-label="Import or export" className="-mx-5 -mt-5 mb-5 flex border-b border-theme-primary">
        {tab('export', 'Export')}
        {tab('import', 'Import')}
      </div>

      {activeTab === 'export' && (
        <div role="tabpanel" id="ideas-export-panel" aria-labelledby="ideas-export-tab" className="space-y-4">
          <fieldset>
            <legend className="text-base font-semibold text-theme-primary">Export format</legend>
            <p className="mb-4 mt-1 text-sm text-theme-secondary">Choose a format to export all your ideas.</p>
            <div className="space-y-2">
              {(['json', 'csv', 'markdown'] as const).map((format) => (
                <label
                  key={format}
                  className={`flex cursor-pointer items-center rounded-lg border p-4 ${
                    exportFormat === format ? 'border-[var(--text-primary)] bg-theme-tertiary' : 'border-theme-primary hover:bg-theme-tertiary'
                  }`}
                >
                  <input
                    type="radio"
                    name="exportFormat"
                    value={format}
                    checked={exportFormat === format}
                    onChange={(e) => setExportFormat(e.target.value as typeof exportFormat)}
                    className="mr-4 h-4 w-4"
                  />
                  <span className="flex-1">
                    <span className="block font-semibold text-theme-primary">
                      {format === 'json' ? 'JSON' : format === 'csv' ? 'CSV' : 'Markdown'}
                    </span>
                    <span className="mt-1 block text-sm text-theme-secondary">
                      {format === 'json' && 'Structured data, best for backups'}
                      {format === 'csv' && 'A spreadsheet, easy to open in Excel or Numbers'}
                      {format === 'markdown' && 'Plain text, works with Apple Notes'}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      )}

      {activeTab === 'import' && (
        <div role="tabpanel" id="ideas-import-panel" aria-labelledby="ideas-import-tab" className="space-y-5">
          <div>
            <h3 className="text-base font-semibold text-theme-primary">Bring ideas from your notes</h3>
            <p className="mt-1 text-sm text-theme-secondary">
              Upload one export file or archive. Manifest reads the notes, picks out the startup ideas and imports only
              those.
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="manifest-panel-muted p-4">
              <p className="text-sm font-semibold text-theme-primary">Apple Notes</p>
              <p className="mt-1 text-sm leading-6 text-theme-secondary">
                Export from Notes on a Mac as Markdown or PDF. For several notes, zip the folder and upload it once.
              </p>
              <p className="mt-2 text-xs text-theme-secondary">.md, .markdown, .html, .txt, .pdf, .zip</p>
            </div>
            <div className="manifest-panel-muted p-4">
              <p className="text-sm font-semibold text-theme-primary">Google Keep</p>
              <p className="mt-1 text-sm leading-6 text-theme-secondary">
                Export Keep from{' '}
                <a href="https://takeout.google.com" target="_blank" rel="noopener noreferrer" className="underline">
                  Google Takeout
                </a>
                , then upload the archive. Labels come through when present.
              </p>
              <p className="mt-2 text-xs text-theme-secondary">.zip, .tgz, .tar.gz</p>
            </div>
          </div>

          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            className={`rounded-lg border-2 border-dashed p-8 text-center ${
              dragActive ? 'border-[var(--text-primary)] bg-theme-tertiary' : 'border-theme-primary'
            }`}
          >
            <input
              ref={fileInputRef}
              id="ideas-import-file"
              type="file"
              accept=".json,.csv,.md,.markdown,.html,.htm,.txt,.pdf,.zip,.tgz,.tar.gz"
              onChange={(e) => {
                if (e.target.files && e.target.files[0]) {
                  handleFileSelect(e.target.files[0]);
                }
              }}
              className="sr-only"
              aria-label="File to import"
            />
            {!importFile ? (
              <>
                <p className="text-sm text-theme-secondary">Drag a file here, or</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="manifest-control manifest-control-secondary mt-2"
                >
                  Choose a file
                </button>
                <p className="mt-3 text-xs text-theme-secondary">
                  JSON, CSV, Markdown, HTML, TXT, PDF, ZIP or TGZ, up to 25 MB
                </p>
              </>
            ) : (
              <div className="space-y-2">
                <p className="font-semibold text-theme-primary">{importFile.name}</p>
                <p className="text-sm text-theme-secondary">{(importFile.size / 1024).toFixed(2)} KB</p>
                <button
                  type="button"
                  onClick={() => {
                    setImportFile(null);
                    if (fileInputRef.current) {
                      fileInputRef.current.value = '';
                    }
                  }}
                  className="manifest-control manifest-control-ghost text-danger"
                >
                  Remove file
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="-mx-5 -mb-5 mt-6 flex items-center justify-end gap-3 border-t border-theme-primary px-5 py-4">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        {activeTab === 'export' ? (
          <Button onClick={handleExport} disabled={isExporting}>
            {isExporting ? (
              <>
                <svg aria-hidden="true" className="h-4 w-4 animate-spin" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                Exporting…
              </>
            ) : (
              'Export ideas'
            )}
          </Button>
        ) : (
          <Button onClick={handleImport} disabled={!importFile || isImporting}>
            {isImporting ? (
              <>
                <svg aria-hidden="true" className="h-4 w-4 animate-spin" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                Importing…
              </>
            ) : (
              'Import ideas'
            )}
          </Button>
        )}
      </div>
    </Dialog>
  );
};

export default ImportExportModal;
