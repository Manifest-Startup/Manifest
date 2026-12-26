import React from "react";
import type { IconType } from "react-icons";
import {
  LuArrowRight, LuArrowUp, LuBookOpen, LuBuilding2, LuCheck, LuChevronDown, LuChevronLeft, LuChevronRight, LuChevronUp,
  LuCircleAlert, LuCircleCheck, LuCircleX, LuClock, LuCode, LuCompass, LuCopy, LuDatabase, LuDownload, LuEllipsis,
  LuExternalLink, LuEye, LuFileText, LuFolder, LuGithub, LuGlobe, LuHeart, LuHistory, LuInfo, LuKeyRound, LuKeyboard,
  LuLayers, LuLayoutGrid, LuLightbulb, LuLoaderCircle, LuLock, LuMail, LuMessageCircle, LuMic, LuMicOff, LuMinus,
  LuMonitor, LuMoon, LuPalette, LuPanelLeft, LuPanelRight, LuPause, LuPencil, LuPlus, LuPuzzle, LuRefreshCw, LuRepeat2,
  LuRotateCcw, LuSearch, LuShare, LuShieldCheck, LuSmartphone, LuSparkles, LuSquare, LuSquarePen, LuSquarePlay, LuSun,
  LuTerminal, LuTrash2, LuTriangleAlert, LuUpload, LuUserRound, LuUsers, LuVolume2, LuVolumeX, LuX, LuZap, LuArrowDown,
} from "react-icons/lu";

/**
 * Every icon in the app comes from this file: one family (Lucide), five sizes, one line thickness.
 *
 * - `xs` inside dense rows and badges · `sm` beside text · `md` icon-only buttons (default)
 * - `lg` tab bars and primary reel actions · `hero` empty states
 *
 * Need another glyph? Add it here. `icons.test.tsx` fails on an `<svg>` drawn in a component.
 */
export const ICON_SIZES = { xs: 16, sm: 18, md: 22, lg: 26, hero: 44 } as const;
export type IconSize = keyof typeof ICON_SIZES;

/** Lines are this many pixels thick at every size, so a small icon never looks bolder than a big one. */
const LINE_PX = 1.6;

export interface IconProps {
  size?: IconSize;
  className?: string;
  style?: React.CSSProperties;
  /** Solid instead of outlined: a liked heart, the selected tab. */
  filled?: boolean;
}

const icon = (Glyph: IconType): React.FC<IconProps> => {
  const Icon: React.FC<IconProps> = ({ size = "md", className = "", style, filled = false }) => {
    const px = ICON_SIZES[size];
    return (
      <Glyph
        aria-hidden="true"
        className={`shrink-0 ${className}`.trim()}
        fill={filled ? "currentColor" : "none"}
        size={px}
        strokeWidth={((LINE_PX * 24) / px).toFixed(2)}
        style={style}
      />
    );
  };
  return Icon;
};

export const AlertIcon = icon(LuCircleAlert);
export const ArrowDownIcon = icon(LuArrowDown);
export const ArrowRightIcon = icon(LuArrowRight);
export const ArrowUpIcon = icon(LuArrowUp);
export const BookIcon = icon(LuBookOpen);
export const BuildingIcon = icon(LuBuilding2);
export const CheckIcon = icon(LuCheck);
export const ChevronDownIcon = icon(LuChevronDown);
export const ChevronLeftIcon = icon(LuChevronLeft);
export const ChevronRightIcon = icon(LuChevronRight);
export const ChevronUpIcon = icon(LuChevronUp);
export const CircleCheckIcon = icon(LuCircleCheck);
export const CircleXIcon = icon(LuCircleX);
export const ClockIcon = icon(LuClock);
export const CloseIcon = icon(LuX);
export const CodeIcon = icon(LuCode);
export const CompassIcon = icon(LuCompass);
export const ComposeIcon = icon(LuSquarePen);
export const CopyIcon = icon(LuCopy);
export const DatabaseIcon = icon(LuDatabase);
export const DocumentIcon = icon(LuFileText);
export const DownloadIcon = icon(LuDownload);
export const ExternalLinkIcon = icon(LuExternalLink);
export const EyeIcon = icon(LuEye);
export const FolderIcon = icon(LuFolder);
export const GithubIcon = icon(LuGithub);
export const GlobeIcon = icon(LuGlobe);
export const GridIcon = icon(LuLayoutGrid);
export const HeartIcon = icon(LuHeart);
export const HistoryIcon = icon(LuHistory);
export const InfoIcon = icon(LuInfo);
export const KeyIcon = icon(LuKeyRound);
export const KeyboardIcon = icon(LuKeyboard);
export const LayersIcon = icon(LuLayers);
export const LightbulbIcon = icon(LuLightbulb);
export const LockIcon = icon(LuLock);
export const MailIcon = icon(LuMail);
export const MessageIcon = icon(LuMessageCircle);
export const MicIcon = icon(LuMic);
export const MicOffIcon = icon(LuMicOff);
export const MinusIcon = icon(LuMinus);
export const MonitorIcon = icon(LuMonitor);
export const MoonIcon = icon(LuMoon);
export const MoreIcon = icon(LuEllipsis);
export const PaletteIcon = icon(LuPalette);
export const PauseIcon = icon(LuPause);
export const PencilIcon = icon(LuPencil);
export const PhoneIcon = icon(LuSmartphone);
export const PlusIcon = icon(LuPlus);
export const PuzzleIcon = icon(LuPuzzle);
export const RefreshIcon = icon(LuRefreshCw);
export const RepostIcon = icon(LuRepeat2);
export const RestartIcon = icon(LuRotateCcw);
export const SearchIcon = icon(LuSearch);
export const ShareIcon = icon(LuShare);
export const ShieldIcon = icon(LuShieldCheck);
export const ShortsIcon = icon(LuSquarePlay);
export const SidebarLeftIcon = icon(LuPanelLeft);
export const SidebarRightIcon = icon(LuPanelRight);
export const SparklesIcon = icon(LuSparkles);
export const StopIcon = icon(LuSquare);
export const SunIcon = icon(LuSun);
export const TerminalIcon = icon(LuTerminal);
export const TrashIcon = icon(LuTrash2);
export const UploadIcon = icon(LuUpload);
export const UserIcon = icon(LuUserRound);
export const UsersIcon = icon(LuUsers);
export const VolumeIcon = icon(LuVolume2);
export const VolumeOffIcon = icon(LuVolumeX);
export const WarningIcon = icon(LuTriangleAlert);
export const ZapIcon = icon(LuZap);

const Loader = icon(LuLoaderCircle);
export const SpinnerIcon: React.FC<IconProps> = ({ className = "", ...props }) => (
  <Loader className={`animate-spin ${className}`.trim()} {...props} />
);
