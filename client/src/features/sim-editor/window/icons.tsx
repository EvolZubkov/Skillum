/**
 * @module features/sim-editor/window/icons
 * @description The lucide icons of the editor window by the names the menu model and the wireframe use
 * (`save`, `undo-2`, …). One table, so a pure module can name an icon without importing React.
 */
import type { ComponentType } from "react";
import {
  AppWindow, ArrowDown, ArrowUp, BookOpen, Bug, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDot, CirclePlay, CircleStop, CircleX,
  ClipboardList, ClipboardPaste, CloudCheck, CloudOff, CloudUpload, Copy, CopyPlus, Download, Ellipsis, FolderPlus, FolderSync, History, Image, Keyboard,
  Layers, LayoutGrid, ListChecks, ListChevronsUpDown, Pencil, SquareCheck, Maximize, Minus, Monitor, MonitorPlay, MonitorSmartphone, MousePointer2, Palette, PanelLeft,
  PanelRight, Pentagon, Plus, RectangleEllipsis, Redo2, Route, Save, Scissors, Settings2, Sparkles, Square, SquareDashed,
  SquareDashedMousePointer, SquareMenu, SquareMousePointer, SquarePlay, Target, TextCursorInput, Trash2, TriangleAlert, Undo2,
  Upload, Waypoints, X, FileUp, Replace, CircleHelp, RotateCcw, ArrowRight, BringToFront, SendToBack, Link, Lock,
  MousePointerClick, Scan, Zap, Eye, EyeOff, Crop, FolderInput, Folder, FolderOpen, Images, ArrowLeft, List, ChevronLeft,
  Loader, Check, GripVertical, UserPen, AlignStartVertical, AlignCenterVertical, AlignEndVertical, AlignStartHorizontal,
  AlignCenterHorizontal, AlignEndHorizontal, AlignVerticalSpaceAround, Split, CornerDownRight, CircleDashed, ListX, Regex, Bold, Italic, TextAlignStart, TextAlignCenter, TextAlignEnd, Pipette, Type, RefreshCw,
  ListOrdered, Focus, Flag, FlaskConical, PanelTop, Info, Map as MapIcon, ArrowRightLeft, LogIn, LogOut, Funnel, Search,
  SquareTerminal, Database, Terminal, Workflow, Layers2, KeyRound, PenLine, Eraser, Text as TextIcon, CornerDownLeft, SquarePlus,
  Braces, Brackets, Highlighter, OctagonX, Moon, Sun, SunMoon, ScanEye,
  ArrowDownUp, ArrowLeftRight, ArrowUpToLine, ArrowLeftToLine, UnfoldVertical, UnfoldHorizontal, Film, PanelLeftOpen,
  ArrowUpDown, ZoomIn, Mouse, Timer, CirclePause, RotateCw, Columns2, Maximize2,
  type LucideProps,
} from "lucide-react";

const ICONS: Record<string, ComponentType<LucideProps>> = {
  "arrow-up-down": ArrowUpDown, "zoom-in": ZoomIn, mouse: Mouse, timer: Timer, "circle-pause": CirclePause,
  "rotate-cw": RotateCw, "columns-2": Columns2,
  moon: Moon, sun: Sun, "sun-moon": SunMoon, "scan-eye": ScanEye,
  "grip-vertical": GripVertical, "user-pen": UserPen, "align-start-vertical": AlignStartVertical,
  "align-center-vertical": AlignCenterVertical, "align-end-vertical": AlignEndVertical, "align-start-horizontal": AlignStartHorizontal,
  "align-center-horizontal": AlignCenterHorizontal, "align-end-horizontal": AlignEndHorizontal,
  "align-vertical-space-around": AlignVerticalSpaceAround,
  "app-window": AppWindow, "arrow-down": ArrowDown, "arrow-up": ArrowUp, "book-open": BookOpen, bug: Bug,
  "chevron-down": ChevronDown, "chevron-right": ChevronRight, circle: Circle, "circle-check": CircleCheck, "circle-dot": CircleDot,
  "circle-play": CirclePlay, "circle-stop": CircleStop, pencil: Pencil, "square-check": SquareCheck, "list-chevrons-up-down": ListChevronsUpDown, "circle-x": CircleX, "clipboard-list": ClipboardList, "clipboard-paste": ClipboardPaste,
  "cloud-check": CloudCheck, "cloud-off": CloudOff, "cloud-upload": CloudUpload, copy: Copy, "copy-plus": CopyPlus,
  download: Download, ellipsis: Ellipsis, "folder-plus": FolderPlus, "folder-sync": FolderSync, history: History, image: Image, keyboard: Keyboard, layers: Layers,
  "layout-grid": LayoutGrid, "list-checks": ListChecks, maximize: Maximize, minus: Minus, monitor: Monitor,
  "monitor-play": MonitorPlay, "monitor-smartphone": MonitorSmartphone, "mouse-pointer-2": MousePointer2, palette: Palette,
  "panel-left": PanelLeft, "panel-right": PanelRight, pentagon: Pentagon, plus: Plus, "rectangle-ellipsis": RectangleEllipsis,
  "redo-2": Redo2, map: MapIcon, "arrow-right-left": ArrowRightLeft, "log-in": LogIn, "log-out": LogOut, funnel: Funnel, search: Search, route: Route, save: Save, scissors: Scissors, "settings-2": Settings2, sparkles: Sparkles, square: Square,
  "square-dashed": SquareDashed, "square-dashed-mouse-pointer": SquareDashedMousePointer, "square-menu": SquareMenu,
  "square-mouse-pointer": SquareMousePointer, "square-play": SquarePlay, target: Target, "text-cursor-input": TextCursorInput,
  "trash-2": Trash2, "triangle-alert": TriangleAlert, "undo-2": Undo2, upload: Upload, waypoints: Waypoints, x: X,
  "file-up": FileUp, replace: Replace, "circle-help": CircleHelp, "rotate-ccw": RotateCcw, "list-ordered": ListOrdered, "panel-top": PanelTop, focus: Focus, flag: Flag, "flask-conical": FlaskConical, "arrow-right": ArrowRight, "folder-input": FolderInput, folder: Folder, "folder-open": FolderOpen, images: Images,
  "arrow-left": ArrowLeft, list: List, "chevron-left": ChevronLeft, loader: Loader, check: Check,
  "bring-to-front": BringToFront, "send-to-back": SendToBack, link: Link, lock: Lock, "mouse-pointer-click": MousePointerClick,
  scan: Scan, zap: Zap, eye: Eye, "eye-off": EyeOff, crop: Crop, split: Split, "corner-down-right": CornerDownRight,
  "circle-dashed": CircleDashed, "list-x": ListX, regex: Regex, bold: Bold, italic: Italic, "text-align-start": TextAlignStart,
  "text-align-center": TextAlignCenter, "text-align-end": TextAlignEnd, pipette: Pipette, type: Type, "refresh-cw": RefreshCw, info: Info,
  "square-terminal": SquareTerminal, braces: Braces, brackets: Brackets, highlighter: Highlighter, "octagon-x": OctagonX, database: Database, terminal: Terminal, workflow: Workflow,
  "layers-2": Layers2, "key-round": KeyRound, "pen-line": PenLine, eraser: Eraser, text: TextIcon, "corner-down-left": CornerDownLeft,
  "square-plus": SquarePlus, "arrow-down-up": ArrowDownUp, "arrow-left-right": ArrowLeftRight, "arrow-up-to-line": ArrowUpToLine,
  "arrow-left-to-line": ArrowLeftToLine, "unfold-vertical": UnfoldVertical, "unfold-horizontal": UnfoldHorizontal,
  film: Film, "panel-left-open": PanelLeftOpen, "maximize-2": Maximize2,
};

/**
 * Whether the window knows an icon by this name.
 *
 * @param name - The lucide name.
 * @returns `true` when {@link Icon} draws it.
 */
export function hasIcon(name: string): boolean {
  return name in ICONS;
}

/**
 * An icon of the window by its name.
 *
 * @param props - `name` and the size.
 * @returns The icon, or nothing for an unknown name.
 */
export function Icon({ name, size = 16, ...rest }: { name: string; size?: number } & Omit<LucideProps, "size">) {
  const C = ICONS[name];
  return C ? <C size={size} aria-hidden="true" {...rest} /> : null;
}
