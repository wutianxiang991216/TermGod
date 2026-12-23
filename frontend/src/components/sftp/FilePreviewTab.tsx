import { FileText } from 'lucide-react';
import type { WorkspaceTab } from '@/types';
import { FilePreviewPanel } from './FilePreviewPanel';

export interface FilePreviewTabProps {
  tab: WorkspaceTab;
}

export function FilePreviewTab({ tab }: FilePreviewTabProps) {
  if (!tab.previewTarget) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-apple-surface text-apple-secondary">
        <FileText className="w-8 h-8 text-apple-tertiary mb-2" />
        <div className="text-[13px] font-medium text-apple-text">未指定预览文件</div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-w-0 min-h-0 h-full overflow-hidden bg-apple-surface">
      <FilePreviewPanel target={tab.previewTarget} />
    </div>
  );
}

export default FilePreviewTab;
