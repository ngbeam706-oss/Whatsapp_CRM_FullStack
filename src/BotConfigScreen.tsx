import { useState, type FormEvent } from 'react';
import { Bot, Plus, Trash2, Edit2, X, Tag, MessageSquare, ToggleLeft, ToggleRight, Sparkles } from 'lucide-react';
import type { BotRule, CatalogItem } from './types';

interface BotConfigScreenProps {
  botRules: BotRule[];
  onSaveRule: (rule: BotRule) => void;
  onDeleteRule: (id: string) => void;
  onToggleRule: (id: string) => void;
  /** The Bot Flow's services list: a reply's button can open one of them directly. */
  menuItems?: CatalogItem[];
}

// What a reply's button does when the customer taps it (ids the server's bot understands, server/bot.cjs).
const BUTTON_ACTIONS = [
  { id: 'btn_menu', label: 'Open the services list' },
  { id: 'btn_talk_staff', label: 'Talk to our team (the bot pauses)' },
  { id: 'btn_raise_query', label: 'Raise a query' },
];
type ButtonRow = { action: string; title: string };
const emptyRows = (): ButtonRow[] => [{ action: 'btn_menu', title: '' }, { action: 'btn_talk_staff', title: '' }, { action: 'btn_talk_staff', title: '' }];

export default function BotConfigScreen({ botRules, onSaveRule, onDeleteRule, onToggleRule, menuItems = [] }: BotConfigScreenProps) {
  const [editingRule, setEditingRule] = useState<BotRule | null>(null);
  const [keyword, setKeyword] = useState('');
  const [matchType, setMatchType] = useState('contains'); // 'exact' or 'contains'
  const [responseType, setResponseType] = useState('text'); // 'text' or 'buttons'
  const [responseText, setResponseText] = useState('');
  // Each button: what it does (a known action, one option of the services list, or the id it already had) + its text.
  const [rows, setRows] = useState<ButtonRow[]>(emptyRows);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const setRow = (i: number, patch: Partial<ButtonRow>) => setRows(r => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const knownAction = (id: string) => BUTTON_ACTIONS.some(a => a.id === id) || menuItems.some(m => `btn_${m.id}` === id);
  const actionLabel = (id: string) => BUTTON_ACTIONS.find(a => a.id === id)?.label
    || (menuItems.find(m => `btn_${m.id}` === id) ? `Open "${menuItems.find(m => `btn_${m.id}` === id)?.title}"` : 'Keep what it does now');

  const openCreateModal = () => {
    setEditingRule(null);
    setKeyword('');
    setMatchType('contains');
    setResponseType('text');
    setResponseText('');
    setRows(emptyRows());
    setIsModalOpen(true);
  };

  const openEditModal = (rule: BotRule) => {
    setEditingRule(rule);
    setKeyword(rule.keyword);
    setMatchType(rule.matchType || 'contains');
    setResponseType(rule.responseType || 'text');
    setResponseText(rule.responseText || '');
    // Keep each button's own action (never replace it with a new code on save).
    const existing: ButtonRow[] = (rule.buttons || []).slice(0, 3).map(b => ({ action: String(b.id || 'btn_talk_staff'), title: b.title || '' }));
    setRows([...existing, ...emptyRows().slice(existing.length)]);
    setIsModalOpen(true);
  };

  const handleSave = (e: FormEvent) => {
    e.preventDefault();
    if (!keyword.trim() || !responseText.trim()) return;

    const buttons: Array<{ id: string; title: string }> = [];
    if (responseType === 'buttons') {
      // WhatsApp needs a different id per button: the same action twice keeps only the first.
      for (const r of rows) if (r.title.trim() && !buttons.some(b => b.id === r.action)) buttons.push({ id: r.action, title: r.title.trim().slice(0, 20) });
    }

    const payload: BotRule = {
      id: editingRule ? editingRule.id : `rule_${Date.now()}`,
      keyword: keyword.trim().toLowerCase(),
      matchType,
      responseType,
      responseText: responseText.trim(),
      buttons,
      isActive: editingRule ? editingRule.isActive : true
    };

    onSaveRule(payload);
    setIsModalOpen(false);
  };

  return (
    <div className="flex-1 bg-slate-50 flex flex-col h-full overflow-hidden select-text">
      {/* Top Header */}
      <div className="bg-white border-b border-wa-border px-6 py-4 flex items-center justify-between shadow-xs">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-teal-50 text-wa-teal flex items-center justify-center font-bold text-lg border border-teal-200">
            <Bot className="w-5 h-5 text-wa-teal" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-slate-800">Auto-replies</h1>
            <p className="text-sm text-slate-500">When a customer's message contains a word you choose (like "price" or "timings"), the bot answers with your reply straight away.</p>
          </div>
        </div>

        <button
          onClick={openCreateModal}
          className="bg-wa-teal hover:bg-teal-700 text-white text-xs font-semibold px-4 py-2 rounded-lg shadow-sm flex items-center gap-1.5 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Add New Keyword Rule</span>
        </button>
      </div>

      {/* Rules Content List */}
      <div className="flex-1 overflow-y-auto p-6 scrollbar-thin space-y-4">
        {botRules.length === 0 ? (
          <div className="bg-white rounded-xl border border-slate-200 p-12 text-center max-w-md mx-auto my-12 shadow-xs">
            <div className="w-12 h-12 rounded-full bg-teal-50 text-wa-teal flex items-center justify-center mx-auto mb-3">
              <Sparkles className="w-6 h-6" />
            </div>
            <h3 className="font-bold text-sm text-slate-800">No Keyword Rules Configured</h3>
            <p className="text-xs text-slate-500 mt-1 mb-4 leading-relaxed">
              Create your first trigger rule like "price", "diet", or "offer" to automatically send custom replies and WhatsApp buttons.
            </p>
            <button
              onClick={openCreateModal}
              className="bg-wa-teal hover:bg-teal-700 text-white text-xs font-medium px-4 py-2 rounded-lg transition"
            >
              Create Rule
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {botRules.map((rule) => (
              <div
                key={rule.id}
                className={`bg-white rounded-xl border transition shadow-xs flex flex-col justify-between p-4 ${
                  rule.isActive ? 'border-slate-200 hover:border-teal-300' : 'border-slate-200 opacity-60 bg-slate-50/50'
                }`}
              >
                <div>
                  {/* Trigger Badge & Status Toggle */}
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center space-x-1.5">
                      <span className="bg-teal-50 text-teal-800 border border-teal-200 text-xs font-bold px-2.5 py-0.5 rounded-full flex items-center gap-1 font-mono">
                        <Tag className="w-3 h-3 text-teal-600" />
                        "{rule.keyword}"
                      </span>
                      <span className="text-xs text-slate-400 uppercase font-semibold">
                        ({rule.matchType})
                      </span>
                    </div>

                    <button
                      onClick={() => onToggleRule(rule.id)}
                      title={rule.isActive ? 'Disable rule' : 'Enable rule'}
                      className="text-slate-400 hover:text-slate-600 cursor-pointer"
                    >
                      {rule.isActive ? (
                        <ToggleRight className="w-6 h-6 text-wa-teal" />
                      ) : (
                        <ToggleLeft className="w-6 h-6 text-slate-400" />
                      )}
                    </button>
                  </div>

                  {/* Reply Message Preview */}
                  <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-100 mb-3 text-xs text-slate-700 whitespace-pre-wrap line-clamp-4 leading-relaxed font-sans">
                    {rule.responseText}
                  </div>

                  {/* Attached Buttons Preview */}
                  {rule.buttons && rule.buttons.length > 0 && (
                    <div className="space-y-1 mb-3">
                      <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider block">Attached Buttons:</span>
                      <div className="flex flex-wrap gap-1">
                        {rule.buttons.map((btn, i) => (
                          <span key={i} className="bg-white border border-slate-200 text-slate-700 text-xs font-medium px-2 py-0.5 rounded shadow-2xs">
                            {btn.title}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Card Actions */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                  <span className="text-xs text-slate-400 font-medium">
                    {rule.responseType === 'buttons' ? 'Interactive Buttons' : 'Plain Text'}
                  </span>
                  <div className="flex items-center space-x-1">
                    <button
                      onClick={() => openEditModal(rule)}
                      className="p-1.5 hover:bg-slate-100 text-slate-600 hover:text-slate-900 rounded transition cursor-pointer"
                      title="Edit rule"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => onDeleteRule(rule.id)}
                      className="p-1.5 hover:bg-rose-50 text-slate-400 hover:text-rose-600 rounded transition cursor-pointer"
                      title="Delete rule"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Create / Edit Rule Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50">
          <div className="bg-white rounded-xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200 animate-in fade-in zoom-in-95 duration-150">
            <div className="bg-wa-teal text-white px-5 py-3.5 flex items-center justify-between">
              <h3 className="font-bold text-sm flex items-center gap-2">
                <Bot className="w-4 h-4" />
                {editingRule ? 'Edit Keyword Rule' : 'New Automated Keyword Rule'}
              </h3>
              <button onClick={() => setIsModalOpen(false)} className="text-teal-200 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-4 text-xs text-slate-700">
              {/* Keyword & Match Type */}
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Trigger Keyword <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={keyword}
                    onChange={(e) => setKeyword(e.target.value)}
                    placeholder="e.g. price, diet, offers, sample"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg text-xs font-mono focus:ring-1 focus:ring-wa-teal focus:border-wa-teal focus:outline-none"
                  />
                  <p className="text-xs text-slate-400 mt-1">When customer types this word</p>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Match Type
                  </label>
                  <select
                    value={matchType}
                    onChange={(e) => setMatchType(e.target.value)}
                    className="w-full px-2.5 py-2 border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-wa-teal focus:border-wa-teal focus:outline-none bg-white"
                  >
                    <option value="contains">Contains Word</option>
                    <option value="exact">Exact Match</option>
                  </select>
                </div>
              </div>

              {/* Response Type Selector */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Response Format
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setResponseType('text')}
                    className={`py-2 px-3 rounded-lg border text-xs font-medium transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      responseType === 'text'
                        ? 'border-wa-teal bg-teal-50 text-wa-teal font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <MessageSquare className="w-3.5 h-3.5" /> Plain Text Reply
                  </button>
                  <button
                    type="button"
                    onClick={() => setResponseType('buttons')}
                    className={`py-2 px-3 rounded-lg border text-xs font-medium transition cursor-pointer flex items-center justify-center gap-1.5 ${
                      responseType === 'buttons'
                        ? 'border-wa-teal bg-teal-50 text-wa-teal font-bold'
                        : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" /> Text + Quick Buttons
                  </button>
                </div>
              </div>

              {/* Response Body Text */}
              <div>
                <label className="block font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Automated Reply Text <span className="text-rose-500">*</span>
                </label>
                <textarea
                  required
                  rows={4}
                  value={responseText}
                  onChange={(e) => setResponseText(e.target.value)}
                  placeholder="Enter the automated reply message to be delivered to the customer on WhatsApp..."
                  className="w-full p-2.5 border border-slate-300 rounded-lg text-xs focus:ring-1 focus:ring-wa-teal focus:border-wa-teal focus:outline-none resize-none leading-relaxed"
                ></textarea>
              </div>

              {/* Quick Reply Buttons (if buttons selected) */}
              {responseType === 'buttons' && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                  <label className="block font-bold text-slate-700 uppercase tracking-wider text-xs">
                    Buttons (max 3, up to 20 characters each; leave the text empty to skip one)
                  </label>
                  {rows.map((r, i) => (
                    <div key={i} className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-testid="rule-button-row">
                      <input
                        type="text"
                        maxLength={20}
                        value={r.title}
                        onChange={(e) => setRow(i, { title: e.target.value })}
                        placeholder={`Button ${i + 1} text (e.g. ${i === 0 ? '🩺 Book appointment' : i === 1 ? '💬 Talk to our team' : '📍 Timings'})`}
                        aria-label={`Button ${i + 1} text`}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white focus:outline-none focus:border-wa-teal"
                      />
                      <select
                        value={r.action}
                        onChange={(e) => setRow(i, { action: e.target.value })}
                        aria-label={`What button ${i + 1} does`}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded text-xs bg-white focus:outline-none focus:border-wa-teal"
                      >
                        {BUTTON_ACTIONS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
                        {menuItems.length > 0 && (
                          <optgroup label="Open one option directly">
                            {menuItems.map(m => <option key={m.id} value={`btn_${m.id}`}>Open "{m.title}"</option>)}
                          </optgroup>
                        )}
                        {!knownAction(r.action) && <option value={r.action}>{actionLabel(r.action)}</option>}
                      </select>
                    </div>
                  ))}
                  <p className="text-xs text-slate-500">Each button needs its own action: the same action twice keeps only the first button.</p>
                </div>
              )}

              {/* Modal Buttons */}
              <div className="pt-2 flex justify-end space-x-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-lg font-medium transition cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-wa-teal hover:bg-teal-700 text-white font-semibold rounded-lg shadow transition cursor-pointer"
                >
                  {editingRule ? 'Save Changes' : 'Create Bot Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

