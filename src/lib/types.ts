export type UserRole = 'super_admin' | 'employee' | 'teacher' | 'student';

// Flat staff member used in UI listings
export interface StaffMember {
  id: string;
  uid?: string;
  role?: string;
  staffId?: string;
  name: string;
  email: string;
  department?: string;
  designation?: string;
  phone?: string;
  isActive?: boolean;
  type?: 'Teaching' | 'Non-Teaching' | string;
  joiningDate?: string;
  qualifications?: string[];
  experienceYears?: number;
  program?: string;
  position?: string;
  status?: string;
}

// Generic server action result
export interface ActionResult {
  success: boolean;
  message?: string;
  error?: string;
  data?: any;
  [key: string]: any;
}

// Teacher timetable schedule entry
export interface ScheduleEntry {
  id: string;
  classId: string;
  courseId: string;
  teacherId: string;
  day: string;
  period: number;
  room?: string;
  class?: string;
  teacherName?: string;
  courseName?: string;
  courseCode?: string;
}

export interface FullTeacherData {
  profile: {
    id: string;
    name: string;
    initials: string;
    staffId?: string;
    email?: string;
    phone?: string;
    program?: string;
    department?: string;
    position?: string;
    status?: string;
    avatarUrl?: string;
    officeLocation?: string;
    joinDate?: string;
    qualifications?: string;
    specialization?: string;
  };
  coursesAssigned: any[];
  schedule: ScheduleEntry[];
  responsibilities: string[];
}

export interface FullStudentData {
  profile: Student;
  attendance: any;
  marks: any;
  fees: any;
  hostelInfo: any;
  coursesEnrolled: any;
}

export interface Profile {
  id: string; // uuid from auth.users
  role: UserRole;
  full_name?: string;
  email?: string;
  phone?: string;
  avatar_url?: string;
  created_at?: string;
  updated_at?: string;
}

export interface Student {
  id: string;
  profile_id?: string;
  college_id?: string;
  program?: string;
  branch?: string;
  current_semester?: number;
  current_year?: number;
  is_hosteler?: boolean;
  is_graduated?: boolean;
  dob?: string;
  admitted_year?: number;
  created_at?: string;
  // UI extended properties
  collegeId?: string;
  name?: string;
  year?: number;
  semester?: number;
  section?: string;
  status?: string;
  type?: string;
  email?: string;
  phone?: string;
  address?: string;
  emergencyContact?: any;
  gender?: string;
  batch?: number | string;
  avatarUrl?: string;
  initials?: string;
  isHosteler?: boolean;
}

export interface ExamSchedule {
  id: string;
  course_id?: string;
  semester?: number;
  program?: string;
  branch?: string;
  exam_date?: string;
  start_time?: string;
  end_time?: string;
  room?: string;
  created_at?: string;
  // UI properties
  courseCode?: string;
  courseName?: string;
  examSessionName?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  status?: string;
  year?: number | string;
  credits?: number;
  maxInternalMarks?: number | null;
  maxExternalMarks?: number | null;
  examType?: string;
  courseId?: string;
}

export interface Complaint {
  id: string;
  student_id: string;
  studentId?: string;
  collegeId?: string;
  room_id?: string;
  roomNumber?: string;
  issue?: string;
  title: string;
  description?: string;
  date?: string;
  status: 'open' | 'in_progress' | 'resolved' | 'Pending' | 'In Progress' | 'Resolved';
  resolved_by?: string;
  created_at?: string;
}

export interface Book {
  id: string;
  isbn?: string;
  title: string;
  author?: string;
  category?: string;
  description?: string;
  cover_url?: string;
  publisher?: string;
  published_year?: number;
  total_copies: number;
  available_copies: number;
  digital_url?: string;
  source: 'physical' | 'digital' | 'both';
  added_by?: string;
  created_at?: string;
}

export interface Classroom {
  id: string;
  name?: string;
  capacity?: number;
  status?: string;
  inviteCode?: string;
  subject?: string;
  memberUids?: string[];
  /** Maintained by the database (classrooms.member_count). */
  memberCount?: number;
  ownerId?: string;
  ownerName?: string;
  createdAt?: string;
  section?: string;
}

export type ExamStatus = 'Pending' | 'Scheduled' | 'Completed' | 'Cancelled' | 'Expired' | string;

export interface Room {
  id: string;
  roomNumber: string;
  capacity: number;
  occupied?: number;
  residents: { studentId: string; studentName: string; collegeId?: string; }[];
}

export interface HostelDetails {
  id: string;
  name: string;
  type: 'Boys' | 'Girls' | string;
  status: 'Operational' | 'Under Maintenance' | 'Closed' | string;
  warden: { name: string; contact: string; email: string; office: string; };
  amenities: string[];
  rulesHighlight: string[];
  rooms: Room[];
  capacity: number;
  occupied: number;
  complaints: Complaint[];
  totalRooms?: number;
  availableRooms?: number;
}

export interface Hostel {
  id: string;
  name?: string;
  type?: 'Boys' | 'Girls' | string;
  status?: 'Closed' | 'Operational' | 'Under Maintenance' | string;
  wardenName?: string;
  wardenContact?: string;
  wardenEmail?: string;
  wardenOffice?: string;
  warden?: string;
  capacity?: number;
  occupied?: number;
}

export interface CourseOption {
  id?: string;
  code?: string;
  name?: string;
  courseId?: string;
  courseName?: string;
  teacherId?: string;
  teacherName?: string;
}

export interface HallTicketData {
  hallTicketNumber?: string;
  studentName?: string;
  collegeId?: string;
  studentCollegeId?: string;
  year?: string | number;
  studentPhotoUrl?: string;
  program?: string;
  branch?: string;
  semester?: number;
  examSessionName?: string;
  exams?: HallTicketExam[];
  instructions?: string;
  controllerSignaturePlaceholder?: string;
  generatedDate?: string;
}

export interface HallTicketExam {
  id?: string;
  courseCode?: string;
  courseName?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
}

