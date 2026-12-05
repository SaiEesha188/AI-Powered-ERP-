// Default automations (BRD §12) and message templates. WhatsApp templates must be approved
// by Meta under `whatsappName` with the same positional parameters as `params`.

export const NOTIFICATION_EVENTS = {
  'attendance.absent': { label: 'Student marked absent', template: 'student_absent', defaultTiming: 'immediate' },
  'calendar.published': { label: 'Holiday or event declared', template: 'calendar_event', defaultTiming: 'immediate' },
  'homework.posted': { label: 'Homework posted', template: 'homework_digest', defaultTiming: 'digest' },
  'material.added': { label: 'New learning material', template: 'material_digest', defaultTiming: 'digest' },
  'circular.published': { label: 'Circular or notice published', template: 'circular', defaultTiming: 'immediate' },
  'exam.scheduled': { label: 'Exam date sheet published', template: 'exam_schedule', defaultTiming: 'immediate' },
  'report_card.published': { label: 'Report card published', template: 'report_card', defaultTiming: 'immediate' },
  'leave.decided': { label: 'Leave approved or rejected', template: 'leave_decision', defaultTiming: 'immediate' },
  'substitution.assigned': { label: 'Substitution period assigned', template: 'substitution', defaultTiming: 'immediate' },
  'fee.receipt': { label: 'Fee payment receipt', template: 'fee_receipt', defaultTiming: 'immediate' },
  'fee.reminder': { label: 'Fee due reminder', template: 'fee_reminder', defaultTiming: 'immediate' },
  'student.birthday': { label: 'Birthday wishes', template: 'birthday', defaultTiming: 'immediate' },
  'student.pickup': { label: 'Early pickup recorded at the gate', template: 'pickup', defaultTiming: 'immediate' },
  'ptm.booked': { label: 'PTM slot booked', template: 'ptm_booked', defaultTiming: 'immediate' },
  'attendance.reminder': { label: 'Attendance not marked (reminder to the class teacher)', template: 'attendance_reminder', defaultTiming: 'immediate' },
} as const satisfies Record<string, { label: string; template: string; defaultTiming: 'immediate' | 'digest' }>;

export type NotificationEventType = keyof typeof NOTIFICATION_EVENTS;
export const NOTIFICATION_EVENT_TYPES = Object.keys(NOTIFICATION_EVENTS) as NotificationEventType[];

export interface MessageTemplate {
  whatsappName: string;
  /** Variable names in WhatsApp parameter order ({{1}}, {{2}}, ...). */
  params: string[];
  /** Body per language; falls back to English. */
  bodies: Record<string, string>;
}

export const MESSAGE_TEMPLATES: Record<string, MessageTemplate> = {
  student_absent: {
    whatsappName: 'student_absent_v1',
    params: ['studentName', 'date', 'instituteName'],
    bodies: {
      en: 'Dear parent, {{studentName}} was marked absent today ({{date}}) at {{instituteName}}. If this is unexpected, please contact the school.',
      hi: 'प्रिय अभिभावक, {{studentName}} को आज ({{date}}) {{instituteName}} में अनुपस्थित दर्ज किया गया है। यदि यह अपेक्षित नहीं है, तो कृपया विद्यालय से संपर्क करें।',
    },
  },
  calendar_event: {
    whatsappName: 'calendar_event_v1',
    params: ['instituteName', 'title', 'dates'],
    bodies: {
      en: '{{instituteName}}: {{title}} on {{dates}}.',
      hi: '{{instituteName}}: {{dates}} को {{title}}।',
    },
  },
  homework_digest: {
    whatsappName: 'homework_digest_v1',
    params: ['studentName', 'items'],
    bodies: {
      en: "Today's homework for {{studentName}}: {{items}}",
      hi: '{{studentName}} का आज का गृहकार्य: {{items}}',
    },
  },
  material_digest: {
    whatsappName: 'material_digest_v1',
    params: ['studentName', 'items'],
    bodies: {
      en: 'New study material for {{studentName}}: {{items}}',
      hi: '{{studentName}} के लिए नई अध्ययन सामग्री: {{items}}',
    },
  },
  circular: {
    whatsappName: 'circular_v1',
    params: ['instituteName', 'title', 'link'],
    bodies: {
      en: '{{instituteName}} circular: {{title}}. Read it here: {{link}}',
      hi: '{{instituteName}} परिपत्र: {{title}}। यहाँ पढ़ें: {{link}}',
    },
  },
};

MESSAGE_TEMPLATES.exam_schedule = {
  whatsappName: 'exam_schedule_v1',
  params: ['studentName', 'examName', 'dates', 'link'],
  bodies: {
    en: 'Exam schedule for {{studentName}}: {{examName}}, {{dates}}. See the date sheet and syllabus: {{link}}',
    hi: '{{studentName}} के लिए परीक्षा कार्यक्रम: {{examName}}, {{dates}}। डेट शीट और पाठ्यक्रम देखें: {{link}}',
  },
};
MESSAGE_TEMPLATES.report_card = {
  whatsappName: 'report_card_v1',
  params: ['studentName', 'examName', 'link'],
  bodies: {
    en: 'The {{examName}} report card for {{studentName}} is ready. Open it here (link expires in 7 days): {{link}}',
    hi: '{{studentName}} का {{examName}} रिपोर्ट कार्ड तैयार है। यहाँ खोलें (लिंक 7 दिन में समाप्त): {{link}}',
  },
};

MESSAGE_TEMPLATES.leave_decision = {
  whatsappName: 'leave_decision_v1',
  params: ['staffName', 'leaveType', 'dates', 'decision', 'note'],
  bodies: {
    en: 'Hi {{staffName}}, your {{leaveType}} for {{dates}} has been {{decision}}. {{note}}',
    hi: 'नमस्ते {{staffName}}, {{dates}} के लिए आपकी {{leaveType}} {{decision}} कर दी गई है। {{note}}',
  },
};
MESSAGE_TEMPLATES.substitution = {
  whatsappName: 'substitution_v1',
  params: ['staffName', 'date', 'period', 'sectionName', 'subjectName', 'absentName'],
  bodies: {
    en: 'Hi {{staffName}}, please take {{period}} on {{date}} for {{sectionName}} ({{subjectName}}) in place of {{absentName}}.',
    hi: 'नमस्ते {{staffName}}, कृपया {{date}} को {{sectionName}} ({{subjectName}}) का {{period}} {{absentName}} के स्थान पर लें।',
  },
};

MESSAGE_TEMPLATES.fee_receipt = {
  whatsappName: 'fee_receipt_v1',
  params: ['instituteName', 'amount', 'studentName', 'receiptNo', 'balance'],
  bodies: {
    en: '{{instituteName}} has received Rs {{amount}} towards fees for {{studentName}}. Receipt {{receiptNo}}. Balance due: Rs {{balance}}.',
    hi: '{{instituteName}} को {{studentName}} की फीस के लिए Rs {{amount}} प्राप्त हुए। रसीद {{receiptNo}}। शेष बकाया: Rs {{balance}}।',
  },
};
MESSAGE_TEMPLATES.attendance_reminder = {
  whatsappName: 'attendance_reminder_v1',
  params: ['staffName', 'sectionName', 'link'],
  bodies: {
    en: 'Hi {{staffName}}, attendance for {{sectionName}} has not been marked yet today. Please mark it now: {{link}}',
    hi: 'नमस्ते {{staffName}}, आज {{sectionName}} की उपस्थिति अभी तक दर्ज नहीं हुई है। कृपया अभी दर्ज करें: {{link}}',
  },
};

MESSAGE_TEMPLATES.fee_reminder = {
  whatsappName: 'fee_reminder_v1',
  params: ['studentName', 'amount', 'dueDate', 'instituteName', 'link'],
  bodies: {
    en: 'Fee reminder: Rs {{amount}} for {{studentName}} was due on {{dueDate}} at {{instituteName}}. Please pay at the school office. Details: {{link}}',
    hi: 'फीस अनुस्मारक: {{instituteName}} में {{studentName}} के लिए Rs {{amount}} की फीस {{dueDate}} को देय थी। कृपया विद्यालय कार्यालय में भुगतान करें। विवरण: {{link}}',
  },
};

MESSAGE_TEMPLATES.birthday = {
  whatsappName: 'birthday_v1',
  params: ['studentName', 'instituteName'],
  bodies: {
    en: 'Happy birthday, {{studentName}}! Warm wishes from everyone at {{instituteName}}.',
    hi: 'जन्मदिन मुबारक हो, {{studentName}}! {{instituteName}} की ओर से हार्दिक शुभकामनाएँ।',
  },
};
MESSAGE_TEMPLATES.pickup = {
  whatsappName: 'pickup_v1',
  params: ['studentName', 'byName', 'time', 'instituteName'],
  bodies: {
    en: '{{studentName}} left {{instituteName}} at {{time}} with {{byName}}. If this is unexpected, call the school at once.',
    hi: '{{studentName}} {{time}} बजे {{byName}} के साथ {{instituteName}} से गए। यदि यह अपेक्षित नहीं है, तो तुरंत विद्यालय को फ़ोन करें।',
  },
};
MESSAGE_TEMPLATES.ptm_booked = {
  whatsappName: 'ptm_booked_v1',
  params: ['staffName', 'studentName', 'date', 'time'],
  bodies: {
    en: 'Hi {{staffName}}, the family of {{studentName}} has booked a PTM slot with you on {{date}} at {{time}}.',
    hi: 'नमस्ते {{staffName}}, {{studentName}} के परिवार ने {{date}} को {{time}} बजे आपके साथ PTM स्लॉट बुक किया है।',
  },
};

export function renderTemplate(key: string, language: string, variables: Record<string, string>): string {
  const template = MESSAGE_TEMPLATES[key];
  if (!template) throw new Error(`Unknown message template: ${key}`);
  const body = template.bodies[language] ?? template.bodies[language.split('-')[0]!] ?? template.bodies.en!;
  return body.replace(/\{\{(\w+)\}\}/g, (_, name: string) => variables[name] ?? '');
}
