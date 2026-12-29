import React from 'react';
import {
  AlertTriangle, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, Ban, BarChart3,
  Calendar, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Circle, CircleAlert, CircleCheck,
  CircleDashed, CircleDot, CircleX, Clock, Code, Contrast, Copy, Diamond, Download, Eye, Factory,
  FileText, GitBranch, Globe, Database, Hourglass, Image, Info, Link, Lock, MapPin, MessageSquare,
  Mic, Minus, Paperclip, Pencil, Plug, Plus, Printer, RefreshCw, RotateCcw, Scan, Search, Settings, Shuffle,
  SkipForward, Sparkles, Square, SquareCheck, Star, StepBack, StepForward, Timer, Trash2, Truck,
  User, Users, Wallet, Workflow, Wrench, X, Zap, Radio, StickyNote, type LucideIcon,
} from 'lucide-react';

// Text symbols and emoji render differently on every OS. This maps the ones HARI
// uses to one consistent icon set.
const ICONS: Record<string, LucideIcon> = {
  '✓': Check, '✅': CircleCheck, '✗': X, '✕': X, '❌': CircleX, '⛔': Ban, '🔴': CircleAlert,
  '⚠': AlertTriangle, 'ℹ': Info, '‼': CircleAlert, '✦': Sparkles, '★': Star, '🔮': Sparkles,
  '●': CircleDot, '◉': CircleDot, '◐': Contrast, '○': CircleDashed, '◇': Diamond, '■': Square, '⏹': Square,
  '☑': SquareCheck, '☐': Square,
  '↑': ArrowUp, '⬆': ArrowUp, '↓': ArrowDown, '←': ArrowLeft, '→': ArrowRight, '↗': ArrowUpRight,
  '▲': ChevronUp, '▼': ChevronDown, '▾': ChevronDown, '◀': ChevronLeft, '▶': ChevronRight, '▸': ChevronRight,
  '⏮': StepBack, '⏩': StepForward, '⏭': SkipForward,
  '↩': RotateCcw, '↺': RotateCcw, '🔄': RefreshCw, '🔀': Shuffle, '⎇': GitBranch,
  '⏱': Timer, '⏰': Clock, '⏳': Hourglass, '⌛': Hourglass, '📅': Calendar,
  '⬇': Download, '⎙': Printer, '⧉': Copy, '⌂': Scan, '⬡': Workflow, '＋': Plus, '－': Minus,
  '✎': Pencil, '✏': Pencil, '🗑': Trash2, '💬': MessageSquare, '📎': Paperclip, '🖼': Image,
  '📄': FileText, '📝': StickyNote, '📊': BarChart3, '🔍': Search, '🔗': Link, '🎤': Mic,
  '👁': Eye, '🔧': Wrench, '⚙': Settings, '⚡': Zap, '🔒': Lock, '💰': Wallet, '📡': Radio,
  '📍': MapPin, '👥': Users, '👤': User, '🔌': Plug, '🗄': Database, '🌐': Globe, '🏭': Factory, '🚛': Truck,
  '</>': Code,
};

const PATTERN = new RegExp(`(${Object.keys(ICONS).join('|')})\\uFE0F?`, 'u');

/** The icon for a single symbol, or null when it has none. */
export function glyphIcon(symbol: string): LucideIcon | null {
  return ICONS[symbol.replace('\uFE0F', '')] ?? null;
}

/** Renders a string with every known symbol in it replaced by its icon. Other text is kept. */
export function Glyph({ children, size = '1.1em' }: { children?: string; size?: string | number }) {
  if (!children) return null;
  // split() with a capture group puts the matched symbols at the odd indexes.
  return (
    <>
      {children.split(PATTERN).map((part, i) => {
        if (i % 2 === 0) return part;
        const Icon = ICONS[part];
        return <Icon key={i} size={size} aria-hidden style={{ display: 'inline-block', verticalAlign: '-0.15em', flexShrink: 0 }} />;
      })}
    </>
  );
}
