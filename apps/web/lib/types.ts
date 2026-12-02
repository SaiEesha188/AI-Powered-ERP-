// Response shapes of the API endpoints the web app uses.

export interface Membership {
  instituteId: string;
  name: string;
  subdomain: string;
  vertical: string;
  roles: { code: string; name: string }[];
}

export interface Me {
  user: { id: string; name: string; phone: string | null; email: string | null; isPlatformAdmin: boolean };
  memberships: Membership[];
  permissions?: string[];
}

export interface Terminology {
  class: string;
  section: string;
  homework: string;
  student: string;
  teacher: string;
  exam: string;
}

export interface Institute {
  id: string;
  name: string;
  vertical: string;
  board: string | null;
  subdomain: string;
  timezone: string;
  settings: {
    terminology: Terminology;
    branding: { logoUrl?: string; primaryColor?: string; reportCardHeader?: string; whatsappSenderName?: string };
    familyChannel: 'whatsapp' | 'none';
    workingDays: number[];
    holidayApprovalRequired: boolean;
    homeworkDigestTime: string;
    attendanceCutoffTime: string;
    circularApprovalRequired: boolean;
  };
}

export interface ClassRow {
  id: string;
  name: string;
  level: number;
  subjects: { id: string; name: string; code: string; type: string; periodsPerWeek: number | null }[];
}

export interface Subject {
  id: string;
  name: string;
  code: string;
  type: 'scholastic' | 'co_scholastic' | 'elective';
}

export interface SectionRow {
  id: string;
  name: string;
  classId: string;
  className: string;
  classLevel: number;
  academicYearId: string;
  classTeacherId: string | null;
  classTeacher: { id: string; name: string } | null;
  assignments: { id: string; staffId: string; staffName: string; subjectId: string; subjectName: string }[];
}

export interface StaffRow {
  id: string;
  userId: string;
  name: string;
  phone: string | null;
  employeeCode: string | null;
  designation: string;
  joiningDate: string | null;
  status: 'active' | 'left';
  roles: string[];
}

export interface StudentRow {
  id: string;
  admissionNo: string;
  name: string;
  gender: string | null;
  status: string;
  sectionId: string | null;
  sectionName: string | null;
  classId: string | null;
  className: string | null;
  rollNo: number | null;
}

export interface StudentDetail {
  id: string;
  admissionNo: string;
  name: string;
  dob: string | null;
  gender: string | null;
  admissionDate: string | null;
  status: string;
  medicalNotes: string | null;
  guardians: { guardianId: string; userId: string; name: string; phone: string | null; relation: string; isPrimary: boolean; whatsappOptIn: boolean; language: string }[];
  enrollments: { academicYear: string; isCurrentYear: boolean; sectionId: string; sectionName: string; className: string; rollNo: number | null; status: string }[];
  siblings: { id: string; name: string; admissionNo: string }[];
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'half_day' | 'leave';

export interface Roster {
  sectionId: string;
  date: string;
  periodNo: number;
  day: { working: boolean; reason?: string; halfDay: boolean };
  marked: boolean;
  markedAt: string | null;
  canEdit: boolean;
  students: { studentId: string; name: string; admissionNo: string; rollNo: number | null; status: AttendanceStatus; remark: string | null }[];
}

export interface DailySummary {
  date: string;
  cutoffTime: string;
  totals: { sections: number; sectionsMarked: number; sectionsMarkedOnTime: number; present: number; absent: number; late: number; halfDay: number; leave: number; attendancePercent: number | null };
  sections: {
    sectionId: string;
    sectionName: string;
    classId: string;
    className: string;
    enrolled: number;
    closed: string | null;
    marked: boolean;
    markedAt: string | null;
    markedOnTime: boolean;
    counts: { present: number; absent: number; late: number; halfDay: number; leave: number } | null;
  }[];
  notMarked: { sectionId: string; className: string; sectionName: string }[];
}

export interface CalendarEvent {
  id: string;
  type: 'holiday' | 'half_day' | 'event' | 'exam' | 'ptm';
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  scope: 'all' | 'classes' | 'staff';
  status: 'pending' | 'approved' | 'rejected';
  classes: { classId: string; className: string }[];
}

export interface FileLink {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
  url: string;
}

export interface Homework {
  id: string;
  sectionId: string;
  sectionName: string;
  className: string;
  subjectId: string;
  subjectName: string;
  staffId: string;
  teacherName: string;
  title: string;
  instructions: string | null;
  dueDate: string;
  links: { url: string; label?: string }[];
  isUrgent: boolean;
  status: 'published' | 'cancelled';
  createdAt: string;
  attachments: FileLink[];
  completion?: { done: number; late: number; pending: number } | 'done' | 'late' | 'pending' | null;
  feedback?: string | null;
}

export interface Circular {
  id: string;
  type: 'circular' | 'notice';
  title: string;
  body: string;
  requiresAck: boolean;
  status: 'draft' | 'pending_approval' | 'published';
  createdBy: string;
  publishedAt: string | null;
  createdAt: string;
  recipients?: number;
  read?: number;
  acknowledged?: number;
  readAt?: string | null;
  acknowledgedAt?: string | null;
  attachments?: FileLink[];
}

export interface Child {
  id: string;
  name: string;
  admissionNo: string;
  relation: string;
  sectionId: string | null;
  sectionName: string | null;
  className: string | null;
  classId: string | null;
  rollNo: number | null;
}

export interface Material {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  chapter: string | null;
  title: string;
  description: string | null;
  type: 'link' | 'file';
  url: string | null;
  audience: 'staff' | 'students' | 'everyone';
  createdBy: string;
  createdByName: string;
  createdAt: string;
  file: FileLink | null;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  ip: string | null;
  at: string;
}

export interface PermissionDef {
  code: string;
  module: string;
  description: string;
}

export interface Role {
  id: string;
  code: string;
  name: string;
  isSystem: boolean;
  permissions: string[];
}

export interface UserRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: string;
  roles: { code: string; name: string }[];
}

export interface Tenant {
  instituteId: string;
  name: string;
  subdomain: string;
  vertical: string;
  status: string;
  organizationId: string;
  organizationName: string;
  organizationStatus: string;
  plan: string | null;
  seats: number | null;
  renewalDate: string | null;
}

export interface OrgUsage {
  id: string;
  name: string;
  plan: string | null;
  quota: number | null;
  used: number;
  percent: number | null;
  alert: 'warning' | 'exceeded' | null;
}

export interface TrendPoint {
  date: string;
  total: number;
  present: number;
  absent: number;
  late: number;
  halfDay: number;
  percent: number | null;
}

export interface AssessmentType {
  id: string;
  name: string;
  weightage: number;
  seq: number;
}

export interface GradeScale {
  id: string;
  name: string;
  isDefault: boolean;
  bands: { id?: string; minPct: number; maxPct: number; grade: string; points: number | null; description: string | null }[];
}

export type ExamStatus = 'draft' | 'scheduled' | 'locked' | 'published';

export interface ExamRow {
  id: string;
  name: string;
  assessmentTypeId: string;
  assessmentType: string;
  startDate: string;
  endDate: string;
  status: ExamStatus;
  gradeScaleId: string | null;
  publishedAt: string | null;
  papers: number;
  classes: { id: string; name: string }[];
}

export interface ExamPaper {
  id: string;
  classId: string;
  className: string;
  subjectId: string;
  subjectName: string;
  date: string | null;
  maxMarks: number;
  passMarks: number;
  syllabusScope: string | null;
}

export interface ExamSection {
  id: string;
  name: string;
  classId: string;
  className: string;
  classTeacherId: string | null;
  students: number;
  papers: number;
  expected: number;
  entered: number;
  locked: boolean;
  lockedAt: string | null;
}

export interface ExamDetail extends Omit<ExamRow, 'papers' | 'classes'> {
  papers: ExamPaper[];
  sections: ExamSection[];
  reportCards: { total: number; published: number };
}

export interface MarksGridData {
  paper: { id: string; examId: string; examName: string; subjectName: string; maxMarks: number; passMarks: number; status: ExamStatus };
  locked: boolean;
  canEdit: boolean;
  students: { studentId: string; name: string; rollNo: number | null; admissionNo: string; marks: number | null; absent: boolean }[];
}

export interface MarksTask {
  examId: string;
  examName: string;
  status: ExamStatus;
  paperId: string;
  subjectName: string;
  date: string | null;
  maxMarks: number;
  sectionId: string;
  sectionName: string;
  className: string;
  students: number;
  entered: number;
  locked: boolean;
  isClassTeacher: boolean;
}

export interface ReportCardSubject {
  subjectId: string;
  subject: string;
  maxMarks: number;
  marks: number | null;
  absent: boolean;
  percent: number | null;
  grade: string | null;
  points: number | null;
  passed: boolean | null;
  classAverage: number | null;
}

export interface ReportCardData {
  subjects: ReportCardSubject[];
  totalMarks: number;
  totalMax: number;
  percent: number | null;
  grade: string | null;
  points: number | null;
  passed: boolean;
  rank: number | null;
  sectionSize: number;
  attendancePercent: number | null;
  sectionName: string;
  className: string;
  rollNo: number | null;
}

export interface ReportCardRow {
  id: string;
  studentId: string;
  name: string;
  admissionNo: string;
  className: string;
  sectionName: string;
  rollNo: number | null;
  percent: number | null;
  grade: string | null;
  rank: number | null;
  passed: boolean;
  hasRemarks: boolean;
  status: 'draft' | 'published';
}

export interface ReportCardDetail {
  id: string;
  examId: string;
  examName: string;
  startDate: string;
  endDate: string;
  studentId: string;
  studentName: string;
  admissionNo: string;
  data: ReportCardData;
  remarks: string | null;
  status: 'draft' | 'published';
  publishedAt: string | null;
}

export interface ChildExam {
  examId: string;
  examName: string;
  status: ExamStatus;
  startDate: string;
  endDate: string;
  papers: { subject: string; date: string | null; maxMarks: number; syllabusScope: string | null }[];
}

export interface ChildResult {
  id: string;
  examId: string;
  examName: string;
  assessmentType: string;
  startDate: string;
  endDate: string;
  publishedAt: string | null;
  percent: number | null;
  grade: string | null;
  passed: boolean;
}

export interface PeriodSlot {
  id: string;
  seq: number;
  label: string;
  startTime: string;
  endTime: string;
  isBreak: boolean;
}

export interface TimetableEntry {
  id: string;
  sectionId: string;
  sectionName: string;
  className: string;
  dayOfWeek: number;
  slotId: string;
  subjectId: string;
  subjectName: string;
  staffId: string | null;
  staffName: string | null;
  room: string | null;
}

export interface SectionTimetable {
  section: { id: string; name: string; classId: string; className: string };
  days: number[];
  slots: PeriodSlot[];
  entries: TimetableEntry[];
}

export interface MyTimetable {
  staffId: string;
  date: string;
  dayOfWeek: number;
  days: number[];
  slots: PeriodSlot[];
  entries: TimetableEntry[];
  covering: (TimetableEntry & { slotLabel: string; startTime: string; endTime: string; substitutionId: string; absentName: string | null; note: string | null })[];
  coveredBy: { entryId: string; substituteName: string | null }[];
}

export interface CoverSheet {
  date: string;
  dayOfWeek: number;
  working: boolean;
  slots: PeriodSlot[];
  absent: {
    staffId: string;
    name: string;
    status: string;
    periods: {
      entryId: string;
      slotId: string;
      slotLabel: string;
      startTime: string;
      sectionId: string;
      sectionName: string;
      subjectName: string;
      substitution: { id: string; staffId: string; name: string | null } | null;
      suggestions: { staffId: string; name: string; periodsToday: number }[];
    }[];
  }[];
}

export interface LeaveType {
  id: string;
  name: string;
  code: string;
  daysPerYear: number;
  paid: boolean;
}

export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface LeaveRequest {
  id: string;
  staffId: string;
  staffName: string;
  leaveTypeId: string;
  leaveType: string;
  leaveCode: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
}

export interface LeaveBalance {
  leaveTypeId: string;
  name: string;
  code: string;
  daysPerYear: number;
  used: number;
  pending: number;
  remaining: number;
}

export type StaffAttendanceStatus = 'present' | 'absent' | 'half_day' | 'leave';

export interface StaffAttendanceDay {
  date: string;
  working: boolean;
  totals: { staff: number; marked: number; present: number; absent: number; halfDay: number; leave: number };
  staff: { staffId: string; name: string; designation: string; employeeCode: string | null; status: StaffAttendanceStatus | null; checkIn: string | null; remark: string | null; leaveRequestId: string | null; approvedLeave: string | null }[];
}

export interface StaffAttendanceReport {
  from: string;
  to: string;
  workingDays: number;
  staff: { staffId: string; name: string; designation: string; present: number; absent: number; halfDay: number; leave: number; unmarked: number; percent: number | null }[];
}

export type SyllabusStatus = 'not_started' | 'in_progress' | 'completed';

export interface SyllabusUnit {
  id: string;
  classId: string;
  subjectId: string;
  seq: number;
  name: string;
  topics: string[];
  plannedPeriods: number | null;
  targetDate: string | null;
}

export interface Coverage {
  total: number;
  completed: number;
  inProgress: number;
  behind: number;
  percent: number | null;
}

export interface SyllabusPlan {
  class: { id: string; name: string };
  subject: { id: string; name: string };
  sections: { id: string; name: string }[];
  units: (SyllabusUnit & { sections: { sectionId: string; sectionName: string; status: SyllabusStatus; startedOn: string | null; completedOn: string | null; note: string | null }[] })[];
}

export interface SectionSyllabus {
  section: { id: string; name: string; classId: string; className: string };
  subjects: { id: string; name: string; teachers: string[]; coverage: Coverage; units: (SyllabusUnit & { status: SyllabusStatus; startedOn: string | null; completedOn: string | null; note: string | null })[] }[];
}

export interface CurriculumOverview {
  date: string;
  totals: { combinations: number; planned: number; averagePercent: number | null; behind: number };
  rows: ({ sectionId: string; sectionName: string; classId: string; className: string; subjectId: string; subjectName: string } & Coverage)[];
}

export interface ChildSyllabus {
  subjects: { id: string; name: string; coverage: Coverage; units: { id: string; name: string; topics: string[]; status: SyllabusStatus; completedOn: string | null }[] }[];
}

export interface FeeHead {
  id: string;
  name: string;
  frequency: 'annual' | 'term' | 'monthly' | 'one_time';
  seq: number;
}

export interface FeeStructureItem {
  id: string;
  structureId: string;
  headId: string;
  headName: string;
  label: string;
  amount: number;
  dueDate: string;
  seq: number;
}

export interface FeeStructure {
  id: string;
  classId: string;
  className: string;
  name: string;
  items: FeeStructureItem[];
  total: number;
  students: number;
}

export type InvoiceStatus = 'open' | 'paid' | 'cancelled';

export interface InvoiceLine {
  headName: string;
  label: string;
  amount: number;
  concession: number;
  net: number;
}

export interface InvoiceRow {
  id: string;
  number: string;
  studentId: string;
  studentName: string;
  admissionNo: string;
  title: string;
  dueDate: string;
  gross: number;
  concession: number;
  total: number;
  paid: number;
  balance: number;
  status: InvoiceStatus;
  overdue: boolean;
  sectionId?: string | null;
  sectionName?: string | null;
  className?: string | null;
  createdAt: string;
}

export type PaymentMethod = 'cash' | 'upi' | 'card' | 'cheque' | 'bank_transfer' | 'online';

export interface Payment {
  id: string;
  receiptNo: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  paidOn: string;
  note: string | null;
  receivedBy: string | null;
}

export interface InvoiceDetail extends InvoiceRow {
  lines: InvoiceLine[];
  payments: Payment[];
}

export interface FeesSummary {
  date: string;
  year: string;
  totals: { billed: number; collected: number; outstanding: number; invoices: number; overdueAmount: number; overdueInvoices: number; overdueStudents: number; collectedToday: number; paymentsToday: number };
  byMonth: { month: string; amount: number; count: number }[];
  byClass: { classId: string; className: string; students: number; billed: number; collected: number; outstanding: number; overdue: number }[];
}

export interface Defaulter {
  studentId: string;
  name: string;
  admissionNo: string;
  className: string | null;
  sectionName: string | null;
  overdue: number;
  invoices: number;
  oldestDue: string;
  guardianPhone: string | null;
}

export interface ChildFees {
  outstanding: number;
  overdue: number;
  nextDue: (InvoiceRow & { lines: InvoiceLine[] }) | null;
  invoices: (InvoiceRow & { lines: InvoiceLine[] })[];
  payments: { id: string; receiptNo: string; amount: number; method: PaymentMethod; paidOn: string; invoiceNumber: string; invoiceTitle: string }[];
}

export interface Receipt {
  id: string;
  receiptNo: string;
  amount: number;
  method: PaymentMethod;
  reference: string | null;
  paidOn: string;
  note: string | null;
  receivedBy: string | null;
  invoiceId: string;
  invoiceNumber: string;
  invoiceTitle: string;
  invoiceTotal: number;
  invoicePaid: number;
  balance: number;
  lines: InvoiceLine[];
  studentId: string;
  studentName: string;
  admissionNo: string;
  instituteName: string;
  yearName: string;
  className: string | null;
  sectionName: string | null;
}

export interface PtmEvent {
  id: string;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  scope: string;
  slots: number;
  teachers: number;
  bookings: number;
}

export interface PtmBooking {
  id: string;
  slotId: string;
  studentId: string;
  studentName: string;
  note: string | null;
  className: string | null;
  sectionName: string | null;
}

export interface PtmSlot {
  id: string;
  eventId: string;
  staffId: string;
  date: string;
  startTime: string;
  endTime: string;
  capacity: number;
}

export interface PtmEventDetail {
  event: { id: string; title: string; startDate: string; endDate: string };
  teachers: { staffId: string; staffName: string; slots: (PtmSlot & { staffName: string; bookings: PtmBooking[] })[] }[];
}

export interface MyPtm {
  eventId: string;
  title: string;
  date: string;
  slots: (PtmSlot & { title: string; bookings: PtmBooking[] })[];
}

export interface ChildPtm {
  id: string;
  title: string;
  description: string | null;
  startDate: string;
  endDate: string;
  teachers: {
    staffId: string;
    name: string;
    booking: { id: string; slotId: string; note: string | null; slot?: PtmSlot } | null;
    slots: { id: string; date: string; startTime: string; endTime: string; free: number }[];
  }[];
}

export type GateKind = 'visitor' | 'early_pickup' | 'late_arrival';

export interface GateEntry {
  id: string;
  kind: GateKind;
  name: string;
  phone: string | null;
  purpose: string | null;
  toMeet: string | null;
  studentId: string | null;
  studentName: string | null;
  badgeNo: string | null;
  inAt: string;
  outAt: string | null;
  note: string | null;
  loggedBy: string | null;
}

export interface OfficeChecklist {
  date: string;
  done: number;
  total: number;
  items: { key: string; label: string; done: boolean; count: number; detail: string; href: string }[];
}

export interface OnlineOrder {
  orderId: string;
  provider: 'console' | 'razorpay';
  providerOrderId: string;
  keyId: string | null;
  amount: number;
  currency: string;
  description: string;
  instituteName: string;
  studentName: string;
}
