import { CheckCircle2, Mail, MessageSquare, Phone, Send, X } from 'lucide-react';
import React, { useState } from 'react';
import type { CompanyInfo, LanguageCode, UserProfile } from '../shared/types.ts';
import { apiRequest } from '../utils/apiClient.ts';

interface ContactModalProps {
  open: boolean;
  lang: LanguageCode;
  user: UserProfile | null;
  company: CompanyInfo;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export const ContactModal: React.FC<ContactModalProps> = ({
  open,
  lang,
  user,
  company,
  onClose,
  onNotify,
}) => {
  const [senderName, setSenderName] = useState(user?.displayName || '');
  const [senderEmail, setSenderEmail] = useState(user?.email || '');
  const [topic, setTopic] = useState<'general' | 'support' | 'bug_report' | 'artist_submission' | 'partnership' | 'security'>('general');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTicketId, setSentTicketId] = useState<string | null>(null);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ ok: boolean; id: string }>('/api/contact', {
        method: 'POST',
        body: JSON.stringify({
          senderName: senderName.trim(),
          senderEmail: senderEmail.trim(),
          topic,
          subject: subject.trim(),
          message: message.trim(),
        }),
      });
      setSentTicketId(res.id);
      setSubject('');
      setMessage('');
      onNotify(lang === 'ar' ? 'تم إرسال رسالتك إلى فريق ون جنوبي بنجاح' : 'Message delivered to ONE JUNUBI team');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'تواصل مع ONE JUNUBI' : 'Contact ONE JUNUBI'}
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#13151C] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-display font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-amber-500" />
              {lang === 'ar' ? 'بوابة التواصل والدعم المباشر' : 'ONE JUNUBI Direct Contact Portal'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {company.headquarters} · {company.contactEmail} · {company.contactPhone || '+20 114 948 3721'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setSentTicketId(null);
              onClose();
            }}
            aria-label="Close contact dialog"
            className="w-9 h-9 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <a
              href={`mailto:${company.contactEmail}`}
              className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 hover:border-amber-500"
            >
              <Mail className="w-4 h-4 text-amber-500 shrink-0" />
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">{company.contactEmail}</span>
            </a>
            <a
              href={`tel:${(company.contactPhone || '+201149483721').replace(/\s+/g, '')}`}
              className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 px-3 py-2 hover:border-amber-500"
            >
              <Phone className="w-4 h-4 text-emerald-500 shrink-0" />
              <span className="truncate font-medium text-slate-700 dark:text-slate-200">
                {company.whatsapp || company.contactPhone || '+20 114 948 3721'}
              </span>
            </a>
          </div>

          {sentTicketId ? (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-5 space-y-3 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
              <h3 className="font-display font-bold text-slate-900 dark:text-white">
                {lang === 'ar' ? 'تم استلام رسالتك بنجاح' : 'Message Received'}
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {lang === 'ar'
                  ? `رقم المرجع: ${sentTicketId}. سيقوم فريق ون جنوبي في القاهرة بمراجعة رسالتك.`
                  : `Reference ID: ${sentTicketId}. Our ONE JUNUBI administration team will review your request.`}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSentTicketId(null);
                  onClose();
                }}
                className="px-5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold"
              >
                {lang === 'ar' ? 'إغلاق' : 'Done'}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3">
              {error && (
                <div className="rounded-lg bg-red-500/10 border border-red-500/30 p-2.5 text-xs text-red-500">
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'الاسم الكامل' : 'Your Name'}
                  </label>
                  <input
                    type="text"
                    required
                    value={senderName}
                    onChange={(e) => setSenderName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'البريد الإلكتروني' : 'Email Address'}
                  </label>
                  <input
                    type="email"
                    required
                    value={senderEmail}
                    onChange={(e) => setSenderEmail(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'الموضوع / القسم' : 'Inquiry Topic'}
                  </label>
                  <select
                    value={topic}
                    onChange={(e) => setTopic(e.target.value as typeof topic)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="general">{lang === 'ar' ? 'استفسار عام' : 'General Inquiry'}</option>
                    <option value="support">{lang === 'ar' ? 'دعم فني' : 'Technical Support'}</option>
                    <option value="bug_report">{lang === 'ar' ? 'بلاغ عطل / قناة' : 'Stream / Bug Report'}</option>
                    <option value="artist_submission">{lang === 'ar' ? 'تقديم فنان / موهبة' : 'Artist / Creator Submission'}</option>
                    <option value="partnership">{lang === 'ar' ? 'شراكة وإعلانات' : 'Partnership & Sponsorship'}</option>
                    <option value="security">{lang === 'ar' ? 'الأمان والخصوصية' : 'Security Disclosure'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'ar' ? 'عنوان الرسالة' : 'Subject'}
                  </label>
                  <input
                    type="text"
                    required
                    value={subject}
                    onChange={(e) => setSubject(e.target.value)}
                    placeholder={lang === 'ar' ? 'ملخص قصير...' : 'Brief summary...'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {lang === 'ar' ? 'التفاصيل' : 'Message'}
                </label>
                <textarea
                  rows={4}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={
                    lang === 'ar'
                      ? 'اكتب رسالتك أو طلب التقديم أو ملاحظتك هنا...'
                      : 'Write your message, stream feedback, or submission details...'
                  }
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs hover:bg-amber-400 disabled:opacity-50 inline-flex items-center justify-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? '...' : lang === 'ar' ? 'إرسال الرسالة' : 'Send Message'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
