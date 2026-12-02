import { Listing, CampusVideo, StudentOrder, StudentProfile, FlashDrop } from '../types';

export const CURRENT_STUDENT_PROFILE: StudentProfile = {
  name: 'Guest Member',
  email: '',
  gender: 'Female',
  department: 'Business & Trades',
  level: 'ND2',
  matricNumber: '',
  hostelZone: 'School Hostel',
  roomNumber: '',
  phone: '',
  availability: 'Free Now',
  avatarUrl: '',
  isGoogleSignedIn: false,
  registrationCompleted: false,
};

export const INITIAL_FLASH_DROPS: FlashDrop[] = [];

export const INITIAL_CAMPUS_VIDEOS: CampusVideo[] = [];

export const INITIAL_STUDENT_ORDERS: StudentOrder[] = [];

export const INITIAL_LISTINGS: Listing[] = [];
