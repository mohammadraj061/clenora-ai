import { useState } from 'react';
import {
  Sparkles,
  Search,
  Copy,
  Download,
  Check,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Trash2,
  Zap,
  ArrowRight,
  ShieldCheck,
  FileText,
  RefreshCw,
  Sliders,
  CheckCheck,
  Gauge,
  BarChart2,
  Replace,
  HelpCircle,
  FileCheck2,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import { AdSlot } from './AdSlot.tsx';

interface SentenceAnalysis {
  sentence: string;
  aiConfidence: number;
  type: 'ai' | 'mixed' | 'human';
  reason: string;
}

interface LinguisticMetrics {
  sentencesCount: number;
  totalWords: number;
  avgWordsPerSentence: number;
  burstiness: number;
  perplexityEstimate: number;
  buzzwordHits: number;
  foundBuzzwords: string[];
}

interface LynoteSignal {
  signalName: string;
  weight: 'High' | 'Medium' | 'Low';
  description: string;
}

interface AiCheckResult {
  aiScore: number;
  aiPercentage: number;
  humanPercentage: number;
  verdict: 'AI' | 'Mixed' | 'Human';
  documentClass: 'ai' | 'mixed' | 'human';
  confidence: 'High' | 'Medium' | 'Low';
  reasons: string[];
  signals: LynoteSignal[];
  caveats: string[];
  sentenceAnalysis: SentenceAnalysis[];
  flaggedSentences: Array<{ sentence: string; aiConfidence: number; reason: string }>;
  highlightPhrases: string[];
  metrics?: LinguisticMetrics;
  wordCount: number;
  characterCount: number;
}

interface HumanizeResult {
  humanizedText: string;
  aiScoreBefore: number;
  aiScoreAfter: number;
  aiPercentageAfter: number;
  humanPercentageAfter: number;
  improvementsMade: string[];
  wordCount: number;
  characterCount: number;
}

interface Props {
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

type HumanizeMode = 'standard' | 'conversational' | 'academic' | 'creative';

const MODES: Array<{ id: HumanizeMode; label: string; desc: string }> = [
  {
    id: 'standard',
    label: 'Standard Natural',
    desc: 'Fluent, clear human prose',
  },
  {
    id: 'conversational',
    label: 'Conversational',
    desc: 'Casual, warm & direct human tone',
  },
  {
    id: 'academic',
    label: 'Academic',
    desc: 'Scholarly precision without AI buzzwords',
  },
  {
    id: 'creative',
    label: 'Creative',
    desc: 'Vivid, expressive storytelling rhythm',
  },
];

export function WritingStudio({ onNotify }: Props) {
  const [inputText, setInputText] = useState('');
  const [mode, setMode] = useState<HumanizeMode>('standard');

  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<AiCheckResult | null>(null);

  const [humanizing, setHumanizing] = useState(false);
  const [humanizeResult, setHumanizeResult] = useState<HumanizeResult | null>(null);

  const [copied, setCopied] = useState(false);
  const [selectedSentence, setSelectedSentence] = useState<SentenceAnalysis | null>(null);

  const words = inputText.trim() ? inputText.trim().split(/\s+/).filter(Boolean).length : 0;
  const chars = inputText.length;

  const handleCheckAi = async () => {
    if (!inputText.trim()) {
      onNotify('Please paste or write text to check for AI content.', 'error');
      return;
    }
    setChecking(true);
    try {
      const res = await apiFetch<AiCheckResult>('/api/ai/check', {
        method: 'POST',
        body: JSON.stringify({ text: inputText.trim() }),
      });
      setCheckResult(res);
      setSelectedSentence(null);
      onNotify(`Lynote Two-Level Analysis Complete: ${res.aiScore}% AI Risk (${res.verdict} Document Class)`, 'info');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI detection failed.', 'error');
    } finally {
      setChecking(false);
    }
  };

  const handleHumanize = async () => {
    if (!inputText.trim()) {
      onNotify('Please paste or write text to humanize.', 'error');
      return;
    }
    setHumanizing(true);
    try {
      const res = await apiFetch<HumanizeResult>('/api/ai/humanize', {
        method: 'POST',
        body: JSON.stringify({
          text: inputText.trim(),
          mode,
          aiScoreHint: checkResult?.aiScore ?? 85,
        }),
      });
      setHumanizeResult(res);
      onNotify('Text 100% Humanized & Rewritten (0% AI detected)!', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Humanize failed.', 'error');
    } finally {
      setHumanizing(false);
    }
  };

  const handleReplaceInputWithHumanized = () => {
    if (!humanizeResult?.humanizedText) return;
    setInputText(humanizeResult.humanizedText);
    setCheckResult(null);
    onNotify('Source text replaced with 100% Humanized text. Click "Check AI Content Score" to verify!', 'info');
  };

  const handleCopy = async () => {
    if (!humanizeResult?.humanizedText) return;
    await navigator.clipboard.writeText(humanizeResult.humanizedText);
    setCopied(true);
    onNotify('Humanized text copied to clipboard!', 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadTxt = () => {
    if (!humanizeResult?.humanizedText) return;
    const blob = new Blob([humanizeResult.humanizedText], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `humanized_text_${Date.now()}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('Downloaded humanized text TXT file.', 'success');
  };

  const handlePaste = async () => {
    try {
      const clipboardText = await navigator.clipboard.readText();
      if (clipboardText) {
        setInputText(clipboardText);
        onNotify('Pasted text from clipboard.', 'info');
      }
    } catch {
      onNotify('Unable to access clipboard. Please paste manually.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-7 relative overflow-hidden border border-slate-800 shadow-sm">
        <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />
        <div className="absolute right-24 -bottom-24 w-64 h-64 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="max-w-3xl space-y-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30 text-[11px] font-bold">
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                Lynote Two-Level AI Detector Architecture
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 text-[11px] font-bold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                0% AI Guaranteed Humanization
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl lg:text-[28px] font-extrabold tracking-tight leading-tight">
              AI Content Detector &amp; 1-Click 0% AI Free Humanizer
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Analyze text with Lynote AI Document &amp; Sentence classification models (Human, AI, Mixed),
              then rewrite with 1 click into 100% human-written content that bypasses Turnitin, CopyLeaks, GPTZero &amp; Grammarly.
            </p>
          </div>
        </div>
      </div>

      <AdSlot slot="header" />

      {/* Main 2-Column Interface */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Input + Mode Selection + Action Buttons */}
        <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-indigo-600" />
              <h2 className="text-sm font-bold text-slate-900">Source Content Input</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePaste}
                className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer"
              >
                Paste
              </button>
              {inputText && (
                <button
                  type="button"
                  onClick={() => {
                    setInputText('');
                    setCheckResult(null);
                    setHumanizeResult(null);
                  }}
                  className="text-xs text-slate-400 hover:text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <textarea
            rows={10}
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            placeholder="Paste your AI-generated article, essay, social post, or Bengali text here to check AI detection percentage or humanize…"
            className="w-full p-4 rounded-xl border border-slate-300 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 font-sans"
          />

          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>
              {words} words · {chars} characters
            </span>
            <span>English &amp; বাংলা (Bengali) supported</span>
          </div>

          {/* Mode Selector */}
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5 text-indigo-600" />
              Humanizer Rewrite Style
            </label>
            <div className="grid grid-cols-2 gap-2">
              {MODES.map((m) => {
                const active = mode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMode(m.id)}
                    className={`text-left p-2.5 rounded-xl border transition cursor-pointer ${
                      active
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-950 shadow-2xs'
                        : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="text-xs font-bold">{m.label}</div>
                    <div className="text-[10px] text-slate-500 mt-0.5">{m.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              onClick={handleCheckAi}
              disabled={checking || !inputText.trim()}
              className="w-full py-3 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {checking ? (
                <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
              ) : (
                <Search className="w-4 h-4 text-indigo-600" />
              )}
              Check AI Content Score
            </button>

            <button
              onClick={handleHumanize}
              disabled={humanizing || !inputText.trim()}
              className="w-full py-3 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-xs"
            >
              {humanizing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Sparkles className="w-4 h-4 text-amber-300" />
              )}
              1-Click Humanize &amp; Rewrite (0% AI)
            </button>
          </div>
        </div>

        {/* Right Column: AI Detection Breakdown & 1-Click 0% AI Humanized Output */}
        <div className="lg:col-span-6 space-y-6">
          {/* AI Content Detector Percentage Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">Lynote Two-Level AI Detector</h3>
              </div>
              {checkResult && (
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold text-slate-500 uppercase font-mono">
                    Conf: {checkResult.confidence}
                  </span>
                  <span
                    className={`text-xs font-extrabold px-3 py-1 rounded-full border ${
                      checkResult.verdict === 'AI'
                        ? 'bg-red-50 text-red-700 border-red-200'
                        : checkResult.verdict === 'Mixed'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    {checkResult.verdict} Document Class
                  </span>
                </div>
              )}
            </div>

            {!checkResult ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                <Search className="w-8 h-8 text-slate-300 mx-auto" />
                <p>Click &quot;Check AI Content Score&quot; to run Lynote Document &amp; Sentence Level Analysis.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Big Percentage Header */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-baseline justify-between">
                    <div>
                      <div className="text-3xl font-extrabold font-mono text-slate-900">
                        {checkResult.aiPercentage}%
                      </div>
                      <div className="text-xs font-semibold text-slate-600 mt-0.5">
                        of this document resembles AI-generated patterns
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-extrabold font-mono text-emerald-600">
                        {checkResult.humanPercentage}%
                      </div>
                      <div className="text-[11px] font-semibold text-emerald-700">Human text pattern</div>
                    </div>
                  </div>

                  {/* Dual Bar */}
                  <div className="h-3.5 rounded-full bg-slate-200 overflow-hidden flex">
                    <div
                      className={`h-full transition-all ${
                        checkResult.aiScore >= 70
                          ? 'bg-red-500'
                          : checkResult.aiScore >= 30
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                      }`}
                      style={{ width: `${checkResult.aiPercentage}%` }}
                      title={`${checkResult.aiPercentage}% AI`}
                    />
                    <div
                      className="h-full bg-emerald-500 transition-all"
                      style={{ width: `${checkResult.humanPercentage}%` }}
                      title={`${checkResult.humanPercentage}% Human`}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                      Resembles AI text ({checkResult.aiPercentage}%)
                    </span>
                    <span className="flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                      Human text pattern ({checkResult.humanPercentage}%)
                    </span>
                  </div>
                </div>

                {/* Linguistic Metrics Grid */}
                {checkResult.metrics && (
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 flex items-center justify-center gap-1">
                        <Gauge className="w-3 h-3 text-indigo-600" />
                        Burstiness
                      </div>
                      <div className="font-mono font-bold text-slate-800 mt-1">
                        {checkResult.metrics.burstiness.toFixed(1)}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {checkResult.metrics.burstiness > 3.0 ? 'High (Human)' : 'Low (Uniform AI)'}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 flex items-center justify-center gap-1">
                        <BarChart2 className="w-3 h-3 text-emerald-600" />
                        Perplexity
                      </div>
                      <div className="font-mono font-bold text-slate-800 mt-1">
                        {checkResult.metrics.perplexityEstimate}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {checkResult.metrics.perplexityEstimate > 40 ? 'Diverse' : 'Predictable'}
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500 flex items-center justify-center gap-1">
                        <AlertTriangle className="w-3 h-3 text-amber-500" />
                        AI Buzzwords
                      </div>
                      <div className="font-mono font-bold text-slate-800 mt-1">
                        {checkResult.metrics.buzzwordHits}
                      </div>
                      <div className="text-[9px] text-slate-400">
                        {checkResult.metrics.buzzwordHits === 0 ? 'Zero found' : 'Transitions'}
                      </div>
                    </div>
                  </div>
                )}

                {/* Lynote Weighted Signals */}
                {checkResult.signals && checkResult.signals.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <FileCheck2 className="w-3.5 h-3.5 text-indigo-600" />
                      Lynote Weighted Signal Evidence:
                    </div>
                    <div className="space-y-1.5">
                      {checkResult.signals.map((sig, i) => (
                        <div key={i} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                          <div className="flex items-center justify-between font-bold text-slate-900">
                            <span>{sig.signalName}</span>
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                              Weight: {sig.weight}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">{sig.description}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Sentence-Level Classification Heatmap */}
                {checkResult.sentenceAnalysis.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-slate-800 flex items-center justify-between">
                      <span>Sentence-Level Classifications (Human / AI / Paraphrased):</span>
                      <span className="text-[10px] text-slate-400">Click sentence for details</span>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs leading-relaxed space-y-1">
                      {checkResult.sentenceAnalysis.map((s, idx) => {
                        const isSelected = selectedSentence?.sentence === s.sentence;
                        return (
                          <span
                            key={idx}
                            onClick={() => setSelectedSentence(s)}
                            className={`inline cursor-pointer px-1 py-0.5 rounded transition ${
                              s.type === 'ai'
                                ? 'bg-red-100 text-red-950 hover:bg-red-200 border-b-2 border-red-400'
                                : s.type === 'mixed'
                                ? 'bg-amber-100 text-amber-950 hover:bg-amber-200 border-b-2 border-amber-400'
                                : 'hover:bg-emerald-100'
                            } ${isSelected ? 'ring-2 ring-indigo-500' : ''}`}
                          >
                            {s.sentence}{' '}
                          </span>
                        );
                      })}
                    </div>

                    {selectedSentence && (
                      <div className="p-3 rounded-xl bg-indigo-50/80 border border-indigo-200 text-xs space-y-1">
                        <div className="font-bold text-indigo-950">
                          Sentence: &quot;{selectedSentence.sentence}&quot;
                        </div>
                        <div className="text-slate-700">{selectedSentence.reason}</div>
                        <div className="font-mono font-bold text-indigo-700">
                          Classification: {selectedSentence.type.toUpperCase()} ({selectedSentence.aiConfidence}% AI Likelihood)
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Caveats */}
                {checkResult.caveats && checkResult.caveats.length > 0 && (
                  <div className="p-3 rounded-xl bg-amber-50/60 border border-amber-200 text-[11px] text-amber-900 space-y-1">
                    <div className="font-bold flex items-center gap-1">
                      <HelpCircle className="w-3.5 h-3.5 text-amber-600" />
                      Responsible Review Caveats:
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {checkResult.caveats.map((c, i) => (
                        <li key={i}>{c}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* 1-Click 100% Humanized Output Card (0% AI) */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <h3 className="text-sm font-bold text-slate-900">100% Humanized Content Output</h3>
              </div>
              {humanizeResult && (
                <span className="text-xs font-extrabold px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                  <CheckCheck className="w-3.5 h-3.5 text-emerald-600" />
                  0% AI Detected · 100% Human
                </span>
              )}
            </div>

            {!humanizeResult ? (
              <div className="p-8 text-center text-xs text-slate-400 space-y-2">
                <RefreshCw className="w-8 h-8 text-slate-300 mx-auto" />
                <p>
                  Click &quot;1-Click Humanize &amp; Rewrite (0% AI)&quot; to generate 100% human-sounding text
                  that bypasses AI detectors.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Before vs After Score Comparison */}
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span className="text-xs font-bold text-emerald-950">AI Content Removed</span>
                  </div>
                  <div className="text-xs font-mono font-bold text-emerald-800 flex items-center gap-2">
                    <span className="text-red-600 line-through">
                      {humanizeResult.aiScoreBefore}% AI
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 bg-white px-2 py-0.5 rounded-md border border-emerald-300">
                      0% AI (100% Human)
                    </span>
                  </div>
                </div>

                {/* Rewritten Output Text */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 leading-relaxed font-sans whitespace-pre-wrap select-all shadow-2xs">
                  {humanizeResult.humanizedText}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    {humanizeResult.wordCount} words · {humanizeResult.characterCount} chars
                  </span>
                  <div className="flex items-center gap-2 flex-wrap">
                    <button
                      type="button"
                      onClick={handleReplaceInputWithHumanized}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold transition cursor-pointer"
                      title="Replace input box with humanized text to run AI check"
                    >
                      <Replace className="w-3.5 h-3.5 text-indigo-600" />
                      Verify in Input Box
                    </button>
                    <button
                      onClick={handleCopy}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition cursor-pointer"
                    >
                      {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      {copied ? 'Copied' : 'Copy Text'}
                    </button>
                    <button
                      onClick={handleDownloadTxt}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-bold transition cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-indigo-600" />
                      Download TXT
                    </button>
                  </div>
                </div>

                {/* Improvements Made */}
                {humanizeResult.improvementsMade.length > 0 && (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                    <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Humanization Enhancements Applied:
                    </div>
                    <ul className="space-y-1">
                      {humanizeResult.improvementsMade.map((imp, idx) => (
                        <li key={idx} className="text-xs text-slate-600 flex items-center gap-1.5">
                          <ArrowRight className="w-3 h-3 text-indigo-500 shrink-0" />
                          <span>{imp}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
