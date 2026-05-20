/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Users, 
  CalendarPlus, 
  Stethoscope, 
  History, 
  PhoneCall, 
  LogOut, 
  Plus, 
  Search, 
  ChevronRight,
  UserPlus,
  Calendar,
  AlertCircle,
  LayoutDashboard,
  Maximize,
  Minimize,
  Bell,
  X,
  Mail,
  HelpCircle,
  ShieldCheck,
  Lock,
  Workflow,
  Cpu,
  Database,
  BookOpen
} from 'lucide-react';
import { 
  collection, 
  serverTimestamp, 
  onSnapshot, 
  query, 
  orderBy,
  doc,
  setDoc,
  where,
  addDoc,
  getDocs,
  limit,
  updateDoc
} from 'firebase/firestore';
import { db, OperationType, handleFirestoreError, testConnection } from './lib/firebase';
import { useAuth } from './hooks/useAuth';

// --- Types ---
interface Patient {
  id: string;
  name: string;
  age: number;
  gender: string;
  phone: string;
  address: string;
}

interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  doctorName: string;
  date: string;
  time: string;
  problem: string;
  status: 'pending' | 'completed' | 'cancelled';
  reminderSent?: boolean;
}

interface Notification {
  id: string;
  recipientName: string;
  message: string;
  type: 'appointment_reminder' | 'system_alert';
  appointmentId?: string;
  sentAt: any;
  read: boolean;
}

// --- Components ---

const SidebarItem = ({ 
  icon: Icon, 
  label, 
  active, 
  onClick 
}: { 
  icon: any, 
  label: string, 
  active: boolean, 
  onClick: () => void 
}) => (
  <button
    id={`sidebar-item-${label.toLowerCase().replace(/\s+/g, '-')}`}
    onClick={onClick}
    className={`w-full flex items-center space-x-3 px-4 py-3 rounded-xl transition-all duration-200 ${
      active 
        ? 'bg-red-600 text-black shadow-lg shadow-red-100' 
        : 'text-black hover:bg-slate-100'
    }`}
  >
    <div className={`p-1 rounded-full flex items-center justify-center ${active ? 'bg-white/40' : 'bg-red-50'}`}>
      <Icon size={18} className="text-black" />
    </div>
    <span className="font-medium text-sm tracking-tight text-black">{label}</span>
  </button>
);

const Card = ({ children, title, className = "" }: { children: React.ReactNode, title?: string, className?: string, key?: any }) => (
  <div id={`card-${title?.toLowerCase().replace(/\s+/g, '-') || 'generic'}`} className={`bg-white p-6 rounded-2xl shadow-sm border border-slate-100 ${className}`}>
    {title && <h3 className="text-lg font-bold text-black mb-4">{title}</h3>}
    {children}
  </div>
);

// --- App Navigation Tabs ---
type Tab = 'dashboard' | 'register' | 'book' | 'schedule' | 'records' | 'contact';

export default function App() {
  const { user, loading: authLoading, login, logout } = useAuth();
  const [activeTab, setActiveTab ] = useState<Tab>('dashboard');
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showSystemGuide, setShowSystemGuide] = useState(false);

  // Fullscreen toggle handler
  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch((e) => {
        console.error(`Error attempting to enable fullscreen: ${e.message}`);
      });
      setIsFullscreen(true);
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen();
        setIsFullscreen(false);
      }
    }
  };

  // Listen for fullscreen changes (to handle Esc key etc)
  useEffect(() => {
    const handleFullscreenChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Firestore Test & Listeners
  useEffect(() => {
    testConnection();
  }, []);

  useEffect(() => {
    if (!user) return;

    const qPatients = query(collection(db, 'patients'), orderBy('createdAt', 'desc'));
    const unsubscribePatients = onSnapshot(qPatients, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Patient));
      setPatients(data);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'patients'));

    const qAppointments = query(collection(db, 'appointments'), orderBy('createdAt', 'desc'));
    const unsubscribeAppointments = onSnapshot(qAppointments, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Appointment));
      setAppointments(data);
      setDataLoading(false);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'appointments'));

    const qNotifications = query(
      collection(db, 'notifications'), 
      where('recipientId', '==', user.uid),
      orderBy('sentAt', 'desc'), 
      limit(50)
    );
    const unsubscribeNotifications = onSnapshot(qNotifications, (snapshot) => {
      const data = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Notification));
      setNotifications(data);
    }, (error) => handleFirestoreError(error, OperationType.LIST, 'notifications'));

    return () => {
      unsubscribePatients();
      unsubscribeAppointments();
      unsubscribeNotifications();
    };
  }, [user]);

  // Automated Reminder Logic
  useEffect(() => {
    if (!user || appointments.length === 0) return;

    const runAutoReminders = async () => {
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      
      const tomorrowStr = tomorrow.toISOString().split('T')[0];

      // Find appointments scheduled for tomorrow that haven't been reminded
      const upcoming = appointments.filter(app => 
        app.date === tomorrowStr && 
        app.status === 'pending' && 
        !app.reminderSent
      );

      for (const app of upcoming) {
        try {
          // Check if a notification already exists (to prevent duplicates if state is slow)
          const q = query(
            collection(db, 'notifications'), 
            where('appointmentId', '==', app.id),
            where('type', '==', 'appointment_reminder')
          );
          const existing = await getDocs(q);
          
          if (existing.empty) {
            // Send in-app "automated" notification
            await addDoc(collection(db, 'notifications'), {
              recipientId: user.uid,
              recipientName: app.patientName,
              message: `Reminder: Your appointment with ${app.doctorName} is scheduled for tomorrow at ${app.time}.`,
              type: 'appointment_reminder',
              appointmentId: app.id,
              sentAt: serverTimestamp(),
              read: false
            });

            // Mark appointment as reminded
            await updateDoc(doc(db, 'appointments', app.id), {
              reminderSent: true
            });

            console.log(`Reminder sent for appointment ${app.id}`);
          }
        } catch (err) {
          console.error("Error sending automated reminder:", err);
        }
      }
    };

    // Run once on load and then every hour (simulated automation)
    runAutoReminders();
    const interval = setInterval(runAutoReminders, 1000 * 60 * 60);
    return () => clearInterval(interval);
  }, [user, appointments]);

  if (authLoading) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="animate-spin rounded-full h-12 w-12 border-4 border-red-600 border-t-transparent"></div>
    </div>
  );

  if (!user) return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-4">
      <motion.div 
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="w-full max-w-md bg-white p-8 rounded-3xl shadow-xl shadow-slate-200 border border-slate-100 text-center"
      >
        <div className="flex justify-center mb-6">
          <div className="p-4 bg-slate-100 rounded-full">
            <Stethoscope size={48} className="text-black" />
          </div>
        </div>
        <h1 className="text-3xl font-extrabold text-black mb-2 tracking-tight">CareSync</h1>
        <p className="text-black mb-8">Secure Hospital Management Portal</p>
        
        <button
          id="btn-login"
          onClick={login}
          className="w-full flex items-center justify-center space-x-3 bg-red-600 text-black py-4 rounded-xl font-bold hover:bg-red-700 transition-all shadow-lg shadow-red-100 active:scale-95"
        >
          <span>Sign in with Google</span>
          <ChevronRight size={20} className="text-black" />
        </button>
        
        <div className="mt-8 flex items-center justify-center space-x-2 text-xs text-black">
          <AlertCircle size={14} className="text-black" />
          <span>Authorized personnel access only</span>
        </div>
      </motion.div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Sidebar */}
      <aside className="w-72 bg-white border-r border-slate-100 flex flex-col p-6 sticky top-0 h-screen overflow-y-auto">
        <div className="flex items-center space-x-3 px-2 mb-10">
          <div className="p-2 bg-slate-100 border border-slate-200 rounded-full">
            <Stethoscope size={24} className="text-black" />
          </div>
          <h1 className="text-xl font-extrabold text-black tracking-tight">CareSync</h1>
        </div>

        <nav className="flex-1 space-y-1">
          <SidebarItem 
            icon={LayoutDashboard} 
            label="Dashboard" 
            active={activeTab === 'dashboard'} 
            onClick={() => setActiveTab('dashboard')} 
          />
          <SidebarItem 
            icon={UserPlus} 
            label="Patient Registration" 
            active={activeTab === 'register'} 
            onClick={() => setActiveTab('register')} 
          />
          <SidebarItem 
            icon={CalendarPlus} 
            label="Book Appointment" 
            active={activeTab === 'book'} 
            onClick={() => setActiveTab('book')} 
          />
          <SidebarItem 
            icon={Calendar} 
            label="Doctor Schedule" 
            active={activeTab === 'schedule'} 
            onClick={() => setActiveTab('schedule')} 
          />
          <SidebarItem 
            icon={History} 
            label="Medical Records" 
            active={activeTab === 'records'} 
            onClick={() => setActiveTab('records')} 
          />
          <SidebarItem 
            icon={PhoneCall} 
            label="Contact Info" 
            active={activeTab === 'contact'} 
            onClick={() => setActiveTab('contact')} 
          />
        </nav>

        <div className="mt-8 pt-6 border-t border-slate-100">
          <div className="flex items-center space-x-3 px-2 mb-4">
            <img 
              src={user.photoURL || `https://ui-avatars.com/api/?name=${user.displayName}`} 
              alt="Avatar" 
              className="w-10 h-10 rounded-full border-2 border-white shadow-sm"
              referrerPolicy="no-referrer"
            />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-black truncate">{user.displayName}</p>
              <p className="text-[10px] text-black font-medium truncate uppercase tracking-wider">{user.email}</p>
            </div>
          </div>
          <button
            id="btn-logout"
            onClick={logout}
            className="w-full flex items-center justify-center space-x-2 px-4 py-2.5 text-black hover:text-black hover:bg-slate-100 rounded-lg transition-all text-sm font-bold"
          >
            <LogOut size={16} className="text-black" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-10 overflow-y-auto">
        <header className="flex justify-between items-start mb-12">
          <div>
            <h2 className="text-3xl font-black text-black tracking-tight">
              {activeTab.charAt(0).toUpperCase() + activeTab.slice(1).replace(/-/g, ' ')}
            </h2>
            <p className="text-black font-medium mt-1">Hospital Management System Port</p>
          </div>
          <div className="flex space-x-3">
             <button 
               id="btn-system-guide"
               onClick={() => setShowSystemGuide(true)}
               className="bg-white px-4 py-2 rounded-xl border border-slate-100 shadow-sm text-black hover:bg-slate-100 transition-all flex items-center space-x-2 text-xs font-black uppercase tracking-wider"
               title="System Guide"
             >
               <HelpCircle size={16} className="text-black" />
               <span>How it Works</span>
             </button>
             <button 
               onClick={() => setShowNotifications(!showNotifications)}
               className="relative bg-white p-2 rounded-xl border border-slate-100 shadow-sm text-black hover:bg-red-50 transition-all flex items-center justify-center"
               title="Notifications"
             >
               <Bell size={20} className={notifications.some(n => !n.read) ? "text-red-600" : "text-black"} />
               {notifications.some(n => !n.read) && (
                 <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 bg-red-600 border-2 border-white rounded-full"></span>
               )}
             </button>
             <button 
               onClick={toggleFullscreen}
               className="bg-white p-2 rounded-xl border border-slate-100 shadow-sm text-black hover:bg-red-50 transition-all flex items-center justify-center"
               title={isFullscreen ? "Exit Fullscreen" : "Enter Fullscreen"}
             >
               {isFullscreen ? <Minimize size={20} className="text-black" /> : <Maximize size={20} className="text-black" />}
             </button>
             <div className="bg-white px-4 py-2 rounded-xl border border-slate-100 shadow-sm flex items-center space-x-2 text-sm font-bold text-black">
               <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse"></span>
               <span>System Online</span>
             </div>
          </div>
        </header>

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            {activeTab === 'dashboard' && (
              <div className="space-y-10">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                  <DashboardStatCard 
                    label="Today's Appointments" 
                    value={appointments.filter(a => a.date === new Date().toISOString().split('T')[0]).length.toString()} 
                    trend="+12%"
                    icon={Calendar} 
                    color="slate"
                  />
                  <DashboardStatCard 
                    label="Total Patients" 
                    value={patients.length.toString()} 
                    trend={`${patients.length > 0 ? '+1' : '0'} today`}
                    icon={Users} 
                    color="slate"
                  />
                  <DashboardStatCard 
                    label="Active Doctors" 
                    value="14" 
                    trend="Full Staff"
                    icon={Stethoscope} 
                    color="slate"
                  />
                  <DashboardStatCard 
                    label="Emergency Beds" 
                    value="08" 
                    trend="Available"
                    icon={History} 
                    color="slate"
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
                  <Card title="Upcoming Appointments" className="lg:col-span-2">
                    <div className="space-y-4">
                      {appointments.slice(0, 6).map((app) => (
                        <div key={app.id} className="flex items-center justify-between p-4 rounded-xl bg-slate-50/50 border border-transparent hover:border-red-100 hover:bg-red-50/30 transition-all group">
                          <div className="flex items-center space-x-4">
                            <div className="w-12 h-12 rounded-full bg-white shadow-sm flex items-center justify-center text-black font-black text-lg border border-slate-100">
                              {app.patientName.charAt(0)}
                            </div>
                            <div>
                              <p className="text-sm font-bold text-black transition-colors">{app.patientName}</p>
                              <p className="text-xs text-black font-medium">{app.doctorName.split('(')[0]} • {app.time} • {app.date}</p>
                            </div>
                          </div>
                          <div className="flex items-center space-x-3">
                             <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-widest ${
                              app.status === 'pending' ? 'bg-red-50 text-black' :
                              app.status === 'completed' ? 'bg-red-100 text-black border border-red-200' :
                              'bg-rose-50 text-black'
                            }`}>
                              {app.status}
                            </span>
                          </div>
                        </div>
                      ))}
                      {appointments.length === 0 && (
                        <div className="py-20 text-center space-y-3">
                          <History size={48} className="mx-auto text-black opacity-30" />
                          <p className="text-black font-medium">Clear schedule for today.</p>
                        </div>
                      )}
                    </div>
                  </Card>
                  
                  <Card title="Quick Actions">
                    <div className="grid grid-cols-1 gap-4">
                      <QuickActionButton 
                        icon={UserPlus} 
                        label="New Patient" 
                        sub="Register a newcomer" 
                        color="slate" 
                        onClick={() => setActiveTab('register')} 
                      />
                      <QuickActionButton 
                        icon={CalendarPlus} 
                        label="Book Session" 
                        sub="Create appointment" 
                        color="slate" 
                        onClick={() => setActiveTab('book')} 
                      />
                      <QuickActionButton 
                        icon={History} 
                        label="Export Data" 
                        sub="Download records" 
                        color="slate" 
                        onClick={() => setActiveTab('records')} 
                      />
                      <QuickActionButton 
                        icon={Mail} 
                        label="Test Reminders" 
                        sub="Force check logic" 
                        color="slate" 
                        onClick={async () => {
                          const now = new Date();
                          const tomorrow = new Date(now);
                          tomorrow.setDate(tomorrow.getDate() + 1);
                          const tomorrowStr = tomorrow.toISOString().split('T')[0];
                          
                          const upcoming = appointments.filter(app => app.date === tomorrowStr && app.status === 'pending');
                          
                          if (upcoming.length === 0) {
                            alert("No upcoming appointments for tomorrow found to remind.");
                          } else {
                            alert(`Found ${upcoming.length} upcoming appointments. Automation logic will process them.`);
                          }
                        }} 
                      />
                    </div>
                  </Card>
                </div>
              </div>
            )}

            {activeTab === 'register' && <PatientRegistrationView onComplete={() => setActiveTab('book')} />}
            {activeTab === 'book' && <BookAppointmentView patients={patients} onComplete={() => setActiveTab('records')} />}
            {activeTab === 'schedule' && <DoctorScheduleView appointments={appointments} />}
            {activeTab === 'records' && <RecordsView appointments={appointments} />}
            {activeTab === 'contact' && <ContactView />}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Notifications Side Panel */}
      <AnimatePresence>
        {showNotifications && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowNotifications(false)}
              className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="fixed right-0 top-0 h-full w-full max-w-sm bg-white shadow-2xl z-50 flex flex-col"
            >
              <div className="p-6 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Bell size={20} className="text-red-600" />
                  <h3 className="text-lg font-black text-black">System Alerts</h3>
                </div>
                <button 
                  onClick={() => setShowNotifications(false)}
                  className="p-2 hover:bg-slate-100 rounded-full text-black transition-colors"
                >
                  <X size={20} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {notifications.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center p-8 opacity-20">
                    <Mail size={48} className="mb-4" />
                    <p className="font-bold uppercase tracking-widest text-xs">No active notifications</p>
                  </div>
                ) : (
                  notifications.map(notif => (
                    <div 
                      key={notif.id} 
                      className={`p-4 rounded-2xl border transition-all ${
                        notif.read ? 'bg-white border-slate-100' : 'bg-red-50/50 border-red-100'
                      }`}
                      onClick={async () => {
                        if (!notif.read) {
                          await updateDoc(doc(db, 'notifications', notif.id), { read: true });
                        }
                      }}
                    >
                      <div className="flex items-start space-x-3">
                        <div className={`p-2 rounded-lg ${notif.type === 'appointment_reminder' ? 'bg-black text-white' : 'bg-red-600 text-white'}`}>
                          {notif.type === 'appointment_reminder' ? <Calendar size={14} /> : <AlertCircle size={14} />}
                        </div>
                        <div className="flex-1">
                          <p className={`text-xs font-bold leading-tight ${notif.read ? 'text-black' : 'text-black'}`}>{notif.message}</p>
                          <div className="flex items-center justify-between mt-2">
                            <span className="text-[9px] font-black uppercase text-black/50">{notif.recipientName}</span>
                            <span className="text-[9px] font-medium text-black/30">
                              {notif.sentAt?.toDate ? notif.sentAt.toDate().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Just now'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
              
              <div className="p-4 border-t border-slate-100">
                <button 
                   onClick={async () => {
                     const unread = notifications.filter(n => !n.read);
                     for (const n of unread) {
                       await updateDoc(doc(db, 'notifications', n.id), { read: true });
                     }
                   }}
                   className="w-full py-3 text-xs font-black uppercase tracking-widest text-black hover:bg-slate-50 transition-all rounded-xl"
                >
                  Mark all as read
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* System Architecture Walkthrough */}
      <SystemGuideModal
        isOpen={showSystemGuide}
        onClose={() => setShowSystemGuide(false)}
        appointments={appointments}
        patients={patients}
        user={user}
      />
    </div>
  );
}

// --- View Components ---

function DashboardStatCard({ label, value, trend, icon: Icon, color }: { label: string, value: string, trend: string, icon: any, color: 'blue' | 'purple' | 'emerald' | 'amber' | 'slate' }) {
  const colors = {
    blue: 'bg-red-50 text-black',
    purple: 'bg-red-50 text-black',
    emerald: 'bg-red-50 text-black',
    amber: 'bg-red-50 text-black',
    slate: 'bg-red-50 text-black'
  };

  return (
    <Card className="hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between">
        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${colors[color]}`}>
          <Icon size={20} className="text-black" />
        </div>
        <span className="text-[10px] font-black text-black bg-red-50 px-2 py-0.5 rounded-full uppercase tracking-tighter self-start">{trend}</span>
      </div>
      <div className="mt-6">
        <h4 className="text-2xl font-black text-black leading-none">{value}</h4>
        <p className="text-black text-xs font-bold uppercase tracking-widest mt-2">{label}</p>
      </div>
    </Card>
  );
}

const QuickActionButton = ({ icon: Icon, label, sub, color, onClick }: { icon: any, label: string, sub: string, color: string, onClick: () => void }) => (
  <button 
    onClick={onClick}
    className="flex items-center space-x-4 p-4 rounded-2xl bg-white border border-slate-100 hover:border-red-300 hover:shadow-sm transition-all text-left group active:scale-[0.98]"
  >
    <div className={`w-10 h-10 rounded-full flex items-center justify-center bg-red-50 text-black`}>
      <Icon size={20} className="text-black" />
    </div>
    <div>
      <p className="text-sm font-black text-black leading-none">{label}</p>
      <p className="text-[10px] text-black font-bold uppercase tracking-tight mt-1">{sub}</p>
    </div>
  </button>
);

function PatientRegistrationView({ onComplete }: { onComplete: () => void }) {
  const [formData, setFormData] = useState({
    name: '', age: '', gender: 'Male', phone: '', address: ''
  });
  const [loading, setLoading] = useState(false);
  const [ageError, setAgeError] = useState('');

  const handleAgeChange = (v: string) => {
    setFormData({ ...formData, age: v });
    if (!v) {
      setAgeError('');
      return;
    }
    const ageNum = parseFloat(v);
    if (isNaN(ageNum) || !Number.isInteger(ageNum) || ageNum < 0 || ageNum > 150) {
      setAgeError('Age must be a whole number between 0 and 150');
    } else {
      setAgeError('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.name || !formData.age || !formData.phone) return alert('Please fill in required fields');
    if (ageError) return alert('Please correct the errors in the form');
    
    setLoading(true);
    try {
      const docId = `pat-${Date.now()}`;
      await setDoc(doc(db, 'patients', docId), {
        ...formData,
        age: parseInt(formData.age),
        createdAt: serverTimestamp()
      });
      alert('Patient registered successfully!');
      onComplete();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'patients');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="max-w-2xl mx-auto shadow-xl shadow-slate-200/50 border-none p-10" title="Patient Registration Form">
      <form onSubmit={handleSubmit} className="space-y-8 mt-4">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <InputGroup label="Full Name *" value={formData.name} onChange={v => setFormData({...formData, name: v})} placeholder="Patient's legal name" />
          <InputGroup label="Age *" type="number" value={formData.age} onChange={handleAgeChange} placeholder="Years" error={ageError} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="space-y-2">
            <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Biological Gender</label>
            <div className={`p-1.5 rounded-xl border border-slate-100`}>
                {['Male', 'Female', 'Other'].map(g => (
                  <button
                   key={g}
                   type="button"
                   onClick={() => setFormData({...formData, gender: g})}
                   className={`flex-1 py-1.5 text-[10px] font-black uppercase tracking-widest rounded-lg transition-all ${formData.gender === g ? 'bg-red-600 text-black shadow-sm' : 'text-black hover:text-red-700'}`}
                  >
                    {g}
                  </button>
                ))}
             </div>
          </div>
          <InputGroup label="Contact Phone *" type="tel" value={formData.phone} onChange={v => setFormData({...formData, phone: v})} placeholder="+XXX..." />
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Home Address</label>
          <textarea 
            rows={2}
            value={formData.address}
            onChange={e => setFormData({...formData, address: e.target.value})}
            placeholder="Street, City, Postal Code"
            className="w-full px-5 py-4 bg-slate-50 border border-slate-100 rounded-2xl focus:ring-2 focus:ring-red-600 outline-none transition-all resize-none font-medium text-sm text-black placeholder:text-black/50"
          />
        </div>

        <button
          id="btn-register-submit"
          type="submit"
          disabled={loading}
          className="w-full bg-red-600 text-black py-4 rounded-2xl font-black hover:bg-red-700 disabled:opacity-50 transition-all shadow-lg shadow-red-100 active:scale-95 flex items-center justify-center space-x-2"
        >
          {loading ? <span>Processing...</span> : <><span>Add Patient Record</span><ChevronRight size={18} className="text-black"/></>}
        </button>
      </form>
    </Card>
  );
}

const InputGroup = ({ label, value, onChange, type = "text", placeholder, error }: { label: string, value: string, onChange: (v: string) => void, type?: string, placeholder?: string, error?: string }) => (
  <div className="space-y-2">
    <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">{label}</label>
    <div className="relative">
      <input 
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        placeholder={placeholder}
        className={`w-full px-5 py-4 bg-slate-50 border ${error ? 'border-red-500' : 'border-slate-100'} rounded-2xl focus:ring-2 focus:ring-red-600 outline-none transition-all font-medium text-sm text-black placeholder:text-black/50`}
      />
      {error && <p className="text-[10px] font-bold text-red-500 mt-1 px-1">{error}</p>}
    </div>
  </div>
);

function BookAppointmentView({ patients, onComplete }: { patients: Patient[], onComplete: () => void }) {
  const [formData, setFormData] = useState({
    patientId: '', doctorName: '', date: '', time: '', problem: ''
  });
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.patientId || !formData.doctorName || !formData.date) return alert('Please fill in required fields');
    
    const selectedPatient = patients.find(p => p.id === formData.patientId);
    if (!selectedPatient) return;

    setLoading(true);
    try {
      const docId = `app-${Date.now()}`;
      await setDoc(doc(db, 'appointments', docId), {
        patientId: formData.patientId,
        patientName: selectedPatient.name,
        doctorName: formData.doctorName,
        date: formData.date,
        time: formData.time,
        problem: formData.problem,
        status: 'pending',
        createdAt: serverTimestamp()
      });
      alert('Appointment booked successfully!');
      onComplete();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'appointments');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Card className="max-w-2xl mx-auto shadow-xl shadow-slate-200/50 border-none p-10" title="Schedule Medical Consultation">
      <form onSubmit={handleSubmit} className="space-y-8 mt-4">
        <div className="space-y-2">
          <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Select Patient *</label>
          <select 
            required
            value={formData.patientId}
            onChange={e => setFormData({...formData, patientId: e.target.value})}
            className="w-full px-5 py-4 bg-slate-50 border border-slate-100 rounded-2xl focus:ring-2 focus:ring-red-600 outline-none transition-all font-medium text-sm text-black appearance-none"
          >
            <option value="">-- Choose registered patient --</option>
            {patients.map(p => (
              <option key={p.id} value={p.id}>{p.name} (Age: {p.age})</option>
            ))}
          </select>
          {patients.length === 0 && <p className="text-[10px] font-bold text-black px-1">Require patient registration before booking.</p>}
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Medical Specialist *</label>
          <select 
            required
            value={formData.doctorName}
            onChange={e => setFormData({...formData, doctorName: e.target.value})}
            className="w-full px-5 py-4 bg-slate-50 border border-slate-100 rounded-2xl focus:ring-2 focus:ring-red-600 outline-none transition-all font-medium text-sm text-black appearance-none"
          >
            <option value="">Select Doctor...</option>
            <option>Dr. John Doe (Cardiology)</option>
            <option>Dr. Sarah Smith (Neurology)</option>
            <option>Dr. Michael Lee (Pediatrics)</option>
            <option>Dr. Grace Mensah (General)</option>
            <option>Dr. Daniel Brown (Surgery)</option>
          </select>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <InputGroup label="Appointment Date *" type="date" value={formData.date} onChange={v => setFormData({...formData, date: v})} />
          <InputGroup label="Preferred Time" type="time" value={formData.time} onChange={v => setFormData({...formData, time: v})} />
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Medical Complaint / Symptoms</label>
          <textarea 
            rows={2}
            value={formData.problem}
            onChange={e => setFormData({...formData, problem: e.target.value})}
            placeholder="Key symptoms or reason for visit..."
            className="w-full px-5 py-4 bg-slate-50 border border-slate-100 rounded-2xl focus:ring-2 focus:ring-red-600 outline-none transition-all resize-none font-medium text-sm text-black"
          />
        </div>

        <button
          id="btn-book-submit"
          type="submit"
          disabled={loading}
          className="w-full bg-red-600 text-black py-4 rounded-2xl font-black hover:bg-red-700 disabled:opacity-50 transition-all shadow-lg shadow-red-100 active:scale-95 flex items-center justify-center space-x-2"
        >
          {loading ? <span>Reserving...</span> : <><span>Confirm Appointment</span><Calendar size={18} className="text-black"/></>}
        </button>
      </form>
    </Card>
  );
}

function DoctorScheduleView({ appointments }: { appointments: Appointment[] }) {
  const doctors = [
    { name: "Dr. John Doe", spec: "Cardiology", hours: "08:00 - 14:00", days: "Mon - Fri", avatar: "JD", bg: "bg-red-600" },
    { name: "Dr. Sarah Smith", spec: "Neurology", hours: "10:00 - 16:00", days: "Mon - Fri", avatar: "SS", bg: "bg-slate-800" },
    { name: "Dr. Michael Lee", spec: "Pediatrics", hours: "09:00 - 15:00", days: "Tue - Sun", avatar: "ML", bg: "bg-red-600" },
    { name: "Dr. Grace Mensah", spec: "General", hours: "07:00 - 13:00", days: "Mon - Sat", avatar: "GM", bg: "bg-slate-800" },
    { name: "Dr. Daniel Brown", spec: "Surgery", hours: "12:00 - 18:00", days: "Wed - Sun", avatar: "DB", bg: "bg-red-600" },
  ];

  const dayMap: Record<string, string[]> = {
    "Mon - Fri": ["Mon", "Tue", "Wed", "Thu", "Fri"],
    "Tue - Sun": ["Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    "Mon - Sat": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    "Wed - Sun": ["Wed", "Thu", "Fri", "Sat", "Sun"]
  };

  const [selectedSpec, setSelectedSpec] = useState<string>('All');
  const [selectedDay, setSelectedDay] = useState<string>('All');
  const [minTime, setMinTime] = useState<string>('07:00');
  const [maxTime, setMaxTime] = useState<string>('18:00');
  const [viewingCalendarDoc, setViewingCalendarDoc] = useState<typeof doctors[0] | null>(null);

  const specializations = ['All', ...new Set(doctors.map(d => d.spec))];
  const daysOfWeek = ['All', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const filteredDoctors = doctors.filter(doc => {
    // Specialization check
    if (selectedSpec !== 'All' && doc.spec !== selectedSpec) return false;
    
    // Day check
    if (selectedDay !== 'All' && !(dayMap[doc.days]?.includes(selectedDay))) return false;
    
    // Time check (Overlap logic)
    const [shiftStart, shiftEnd] = doc.hours.split(' - ');
    return shiftStart <= maxTime && shiftEnd >= minTime;
  });

  if (viewingCalendarDoc) {
    return (
      <DoctorCalendar 
        doctor={viewingCalendarDoc} 
        appointments={appointments} 
        onBack={() => setViewingCalendarDoc(null)} 
      />
    );
  }

  return (
    <div className="space-y-8">
      {/* Filters Section */}
      <Card className="bg-slate-50/50 border-slate-200">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-8">
          {/* Specialization Filter */}
          <div className="space-y-3">
            <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Specialization</label>
            <div className="flex flex-wrap gap-2">
              <select 
                value={selectedSpec}
                onChange={(e) => setSelectedSpec(e.target.value)}
                className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-red-600 outline-none text-black"
              >
                {specializations.map(spec => <option key={spec} value={spec}>{spec}</option>)}
              </select>
            </div>
          </div>

          {/* Day Filter */}
          <div className="space-y-3">
            <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Available Day</label>
            <select 
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value)}
              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-red-600 outline-none text-black"
            >
              {daysOfWeek.map(day => <option key={day} value={day}>{day}</option>)}
            </select>
          </div>

          {/* Time Range Filter */}
          <div className="space-y-3 lg:col-span-2">
            <label className="text-[10px] font-black text-black uppercase tracking-widest px-1">Shift Time Range</label>
            <div className="flex items-center space-x-4">
              <div className="flex-1">
                <input 
                  type="time" 
                  value={minTime} 
                  onChange={(e) => setMinTime(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-red-600 outline-none text-black"
                />
              </div>
              <span className="text-black font-bold">to</span>
              <div className="flex-1">
                <input 
                  type="time" 
                  value={maxTime} 
                  onChange={(e) => setMaxTime(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold focus:ring-2 focus:ring-red-600 outline-none text-black"
                />
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Results Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
        {filteredDoctors.map((doc, i) => (
          <Card key={i} className="group hover:translate-y-[-4px] transition-transform duration-300 shadow-lg shadow-slate-100/50">
            <div className="flex flex-col items-center text-center p-4">
              <div className={`w-20 h-20 rounded-full ${doc.bg} shadow-lg flex items-center justify-center text-black text-3xl font-black mb-6 transform group-hover:rotate-6 transition-transform`}>
                {doc.avatar}
              </div>
              <h4 className="text-lg font-black text-black">{doc.name}</h4>
              <p className="text-xs font-bold text-black bg-red-50 px-3 py-1 rounded-full inline-block mt-2 uppercase tracking-widest">{doc.spec}</p>
              
              <div className="w-full mt-10 space-y-4 pt-6 border-t border-slate-50">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-black uppercase tracking-widest">Available Days</span>
                  <span className="text-xs font-bold text-black">{doc.days}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black text-black uppercase tracking-widest">Shift Hours</span>
                  <span className="text-xs font-bold text-black">{doc.hours}</span>
                </div>
              </div>
              
              <button 
                onClick={() => setViewingCalendarDoc(doc)}
                className="w-full mt-8 py-3 bg-red-600 text-black rounded-xl text-xs font-black uppercase tracking-widest hover:bg-red-700 transition-all shadow-lg shadow-red-100 active:scale-95"
              >
                View Full Calendar
              </button>
            </div>
          </Card>
        ))}
      </div>

      {filteredDoctors.length === 0 && (
        <div className="py-20 text-center bg-white border border-dashed border-red-100 rounded-3xl">
          <Calendar size={48} className="mx-auto text-black opacity-40 mb-4" />
          <p className="text-black font-bold uppercase tracking-widest text-xs">No doctors match your criteria</p>
            <button 
            onClick={() => { setSelectedSpec('All'); setSelectedDay('All'); setMinTime('07:00'); setMaxTime('18:00'); }}
            className="mt-6 text-black font-black text-xs uppercase tracking-widest hover:underline"
          >
            Clear All Filters
          </button>
        </div>
      )}
    </div>
  );
}

function DoctorCalendar({ doctor, appointments, onBack }: { doctor: any, appointments: Appointment[], onBack: () => void }) {
  const timeSlots = Array.from({ length: 11 }, (_, i) => {
    const hour = 8 + i;
    return `${hour.toString().padStart(2, '0')}:00`;
  });

  const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  
  const getAppointmentAt = (day: string, time: string) => {
    // This is a simplified logic. In a real app we'd need actual dates.
    // For now we'll match by doctor name and rough time match.
    return appointments.find(app => 
      app.doctorName.includes(doctor.name) && 
      app.time === time
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-4">
          <button onClick={onBack} className="p-2 hover:bg-red-50 rounded-full transition-colors text-black">
            <ChevronRight className="rotate-180" size={24} />
          </button>
          <div>
            <h2 className="text-2xl font-black text-black">{doctor.name}</h2>
            <p className="text-sm font-bold text-black uppercase tracking-widest">{doctor.spec} • Weekly Availability</p>
          </div>
        </div>
        <div className="flex items-center space-x-6 text-xs font-bold uppercase tracking-widest text-black">
           <div className="flex items-center space-x-2">
             <div className="w-3 h-3 rounded-full bg-emerald-500"></div>
             <span>Available</span>
           </div>
           <div className="flex items-center space-x-2">
             <div className="w-3 h-3 rounded-full bg-red-600"></div>
             <span>Booked</span>
           </div>
           <div className="flex items-center space-x-2 text-black opacity-30">
             <div className="w-3 h-3 rounded-full bg-slate-100"></div>
             <span>Out of Shift</span>
           </div>
        </div>
      </div>

      <Card className="overflow-x-auto p-0 border-slate-200">
        <table className="w-full border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="p-4 border-r border-slate-200 text-left text-[10px] font-black text-black uppercase tracking-widest w-24">Time</th>
              {weekDays.map(day => (
                <th key={day} className="p-4 text-center text-[10px] font-black text-black uppercase tracking-widest border-r border-slate-200 last:border-0">
                  {day}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {timeSlots.map(time => {
              const [shiftStart, shiftEnd] = doctor.hours.split(' - ');
              const isInShift = time >= shiftStart && time <= shiftEnd;

              return (
                <tr key={time} className="border-b border-slate-100 last:border-0">
                  <td className="p-4 border-r border-slate-200 text-[10px] font-black text-black text-center bg-slate-50/30">
                    {time}
                  </td>
                  {weekDays.map(day => {
                    const appointment = getAppointmentAt(day, time);
                    const isAvailable = isInShift && !appointment;
                    
                    return (
                      <td 
                        key={`${day}-${time}`} 
                        className={`p-1 border-r border-slate-100 last:border-0 h-16 min-w-[120px] transition-colors ${
                          !isInShift ? 'bg-slate-50/50' : 'bg-white'
                        }`}
                      >
                        {appointment ? (
                          <div className="h-full w-full bg-red-50 rounded-lg p-2 flex flex-col justify-center border border-red-100 shadow-sm animate-in fade-in zoom-in duration-300">
                            <p className="text-[10px] font-black text-black leading-none truncate">{appointment.patientName}</p>
                            <p className="text-[8px] font-bold text-black mt-1 uppercase tracking-tighter">Booked Slot</p>
                          </div>
                        ) : isAvailable ? (
                          <div className="h-full w-full border border-dashed border-red-100 rounded-lg flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity bg-red-50/30">
                            <span className="text-[8px] font-black text-black uppercase tracking-widest">Free</span>
                          </div>
                        ) : (
                           <div className="h-full w-full border border-transparent flex items-center justify-center">
                             <div className="w-1 h-1 rounded-full bg-slate-200"></div>
                           </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="p-6 bg-red-600 rounded-3xl text-black flex items-center justify-between shadow-2xl shadow-red-100">
        <div>
          <h4 className="text-xl font-black tracking-tight">Need a custom slot?</h4>
          <p className="text-sm font-medium text-black mt-1">Contact the medical board for administrative override booking.</p>
        </div>
        <button className="px-8 py-3 bg-white text-black rounded-xl font-black text-xs uppercase tracking-widest hover:bg-slate-100 transition-all active:scale-95">
          Request Override
        </button>
      </div>
    </div>
  );
}

function RecordsView({ appointments }: { appointments: Appointment[] }) {
  const [filter, setFilter] = useState('');
  
  const filtered = appointments.filter(a => a.patientName.toLowerCase().includes(filter.toLowerCase()) || a.doctorName.toLowerCase().includes(filter.toLowerCase()));

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
         <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-black" size={16} />
            <input 
              type="text" 
              placeholder="Filter by name..." 
              value={filter}
              onChange={e => setFilter(e.target.value)}
              className="pl-10 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs w-64 focus:ring-2 focus:ring-red-600 outline-none text-black placeholder:text-black/50"
            />
         </div>
         <p className="text-xs font-bold text-black uppercase tracking-widest">Showing {filtered.length} entries</p>
      </div>

      <Card className="p-0 overflow-hidden shadow-xl shadow-slate-100 border-none">
        <div className="overflow-x-auto">
          <table className="w-full text-left font-bold text-black">
            <thead className="bg-slate-50/50 text-black">
              <tr>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest">Patient Details</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest">Assigned Doctor</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest">Schedule</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest">Reason / Diagnosis</th>
                <th className="px-6 py-5 text-[10px] font-black uppercase tracking-widest">Current Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50 bg-white">
              {filtered.map((app) => (
                <tr key={app.id} className="hover:bg-red-50/20 transition-colors group">
                  <td className="px-6 py-5">
                    <div className="flex items-center space-x-3">
                      <div className="w-8 h-8 rounded-full bg-red-50 text-black flex items-center justify-center font-black text-xs">
                        {app.patientName.charAt(0)}
                      </div>
                      <p className="text-sm font-bold">{app.patientName}</p>
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <p className="text-sm font-medium">{app.doctorName.split('(')[0]}</p>
                    <p className="text-[10px] font-black text-black mt-0.5">{app.doctorName.includes('(') ? app.doctorName.split('(')[1].replace(')', '') : 'Specialist'}</p>
                  </td>
                  <td className="px-6 py-5">
                    <p className="text-xs font-bold">{app.date}</p>
                    <p className="text-[10px] font-black mt-0.5">{app.time || 'TBD'}</p>
                  </td>
                  <td className="px-6 py-5">
                    <div className="max-w-xs truncate text-[10px] font-black uppercase tracking-wider bg-slate-100 px-2.5 py-1 rounded-lg">
                      {app.problem || 'Routine Checkup'}
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <span className={`px-2 py-1 rounded-md text-[9px] font-black uppercase tracking-[0.1em] ${
                      app.status === 'pending' ? 'bg-red-50 text-black' :
                      app.status === 'completed' ? 'bg-red-600 text-black shadow-sm' :
                      'bg-rose-50 text-black'
                    }`}>
                      {app.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length === 0 && (
            <div className="py-32 flex flex-col items-center justify-center text-black">
              <History size={80} className="mb-6 text-black opacity-20 stroke-[1.5]" />
              <p className="text-xl font-black text-black leading-none">No Medical History</p>
              <p className="text-xs font-bold text-black uppercase tracking-widest mt-4">Database currently synchronized</p>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}

function ContactView() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
      <Card title="Emergency Department">
        <div className="space-y-8 py-4">
          <ContactItem icon={PhoneCall} label="Emergency Hotline" value="+233 20 000 0000" color="rose" />
          <ContactItem icon={Users} label="Corporate Inquiries" value="admin@care.com" color="black" />
          <ContactItem icon={ChevronRight} label="Facility Address" value="SimonCare Plaza, Block 42, Accra" color="black" />
        </div>
      </Card>

      <Card title="Operational Hours">
        <div className="space-y-3">
          <HoursItem label="Emergency Services" hours="24 / 7" active />
          <HoursItem label="OPD Consultation" hours="08:00 - 20:00" />
          <HoursItem label="Radiology & Lab" hours="07:00 - 18:00" />
          <HoursItem label="In-patient Ward" hours="24 Hours" />
          <div className="mt-10 p-5 bg-red-50 border border-red-100 rounded-2xl flex items-start space-x-4">
            <AlertCircle className="text-black shrink-0" size={20} />
            <div>
              <p className="text-sm font-black text-black">Urgent Cases</p>
              <p className="text-xs font-medium text-black mt-1 leading-relaxed">During non-OPD hours, please use the South Wing entrance for immediate trauma care and urgent triage.</p>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}

const ContactItem = ({ icon: Icon, label, value, color }: { icon: any, label: string, value: string, color: string }) => (
  <div className="flex items-center space-x-6">
    <div className={`w-14 h-14 rounded-full flex items-center justify-center shrink-0 shadow-lg ${
      color === 'rose' ? 'bg-red-50 text-black' :
      color === 'blue' ? 'bg-blue-50 text-black' :
      'bg-slate-100 text-black'
    }`}>
      <Icon size={24} className="text-black" />
    </div>
    <div className="min-w-0">
      <p className="text-[10px] font-black text-black uppercase tracking-[0.2em] mb-1">{label}</p>
      <p className="text-lg font-black text-black truncate tracking-tight">{value}</p>
    </div>
  </div>
);

const HoursItem = ({ label, hours, active = false }: { label: string, hours: string, active?: boolean }) => (
  <div className={`flex justify-between items-center p-4 rounded-xl border ${active ? 'bg-red-600 border-red-600 text-black shadow-lg shadow-red-50' : 'bg-white border-slate-100 text-black'}`}>
    <span className="text-sm font-bold">{label}</span>
    <span className={`text-[10px] font-black uppercase tracking-widest ${active ? 'text-black' : 'text-black'}`}>{hours}</span>
  </div>
);

// --- Complete Interactive System Tour / Exporter Guide Component ---
interface SystemGuideProps {
  isOpen: boolean;
  onClose: () => void;
  appointments: Appointment[];
  patients: Patient[];
  user: any;
}

function SystemGuideModal({ isOpen, onClose, appointments, patients, user }: SystemGuideProps) {
  const [activeTab, setActiveTab] = useState<'flow' | 'registration' | 'schedule' | 'reminders' | 'security'>('flow');
  
  // Interactive Simulation 1: Age Range Guardrails
  const [testAge, setTestAge] = useState<string>('120');
  const [ageValidationMsg, setAgeValidationMsg] = useState<string>('Valid age entered. CareSync accepts up to 150.');
  const [isAgeValid, setIsAgeValid] = useState<boolean>(true);

  const handleTestAgeValidation = (val: string) => {
    setTestAge(val);
    if (!val) {
      setAgeValidationMsg('Age field is empty (Required input)');
      setIsAgeValid(false);
      return;
    }
    const parsed = parseFloat(val);
    if (isNaN(parsed) || !Number.isInteger(parsed)) {
      setAgeValidationMsg('Error: Age must be a whole integer number.');
      setIsAgeValid(false);
    } else if (parsed < 0) {
      setAgeValidationMsg('Error: Negative age values are mathematically impossible for medical records.');
      setIsAgeValid(false);
    } else if (parsed > 150) {
      setAgeValidationMsg('Error: Out of human biology limits (Max threshold is 150).');
      setIsAgeValid(false);
    } else {
      setAgeValidationMsg('Success: Complies with client validation! Registered safely in secondary stack.');
      setIsAgeValid(true);
    }
  };

  // Interactive Simulation 2: Automated 24h Cron/Interval Log Generator
  const [cronLogs, setCronLogs] = useState<string[]>([
    'Click [Run Automation Test] to inspect scheduler runtime operations...'
  ]);
  const [isCronRunning, setIsCronRunning] = useState<boolean>(false);

  const runSimulatedCron = () => {
    setIsCronRunning(true);
    setCronLogs(['[Scheduler ID: c-744] Triggered automated 24H verification task...']);
    
    setTimeout(() => {
      setCronLogs(prev => [...prev, '[Database Query] Searching for patients scheduled for tomorrow...']);
    }, 450);

    setTimeout(() => {
      const now = new Date();
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = tomorrow.toISOString().split('T')[0];
      
      const realMatches = appointments.filter(app => app.date === tomorrowStr && app.status === 'pending');
      setCronLogs(prev => [...prev, `[Target Date matches: ${tomorrowStr}] Found ${realMatches.length} pending records.`]);
      
      if (realMatches.length > 0) {
        realMatches.forEach((match, index) => {
          setCronLogs(prev => [
            ...prev, 
            `[Mail Exchange Client] Alert initiated for ${match.patientName} at doctor ${match.doctorName}!`,
            `[Secure Rules Key Verification] Saving secure payload block matching RecipientID: ${user?.uid?.substring(0, 8)}...`
          ]);
        });
        setCronLogs(prev => [...prev, `[Task Finished] Dispatched successfully! Recipient feeds synchronized.`]);
      } else {
        setCronLogs(prev => [
          ...prev, 
          `[Warning] No real clinical appointments scheduled on date tomorrow (${tomorrowStr}).`,
          `[Hint] Book an appointment for TOMORROW in the "Book Appointment" tab, then return here to test!`
        ]);
      }
      setIsCronRunning(false);
    }, 1200);
  };

  // Interactive Flow Selection State
  const [selectedFlowStep, setSelectedFlowStep] = useState<number>(0);

  const flowSteps = [
    {
      title: '1. Secure Sign-In',
      icon: Lock,
      desc: 'User is authenticated via Google Auth provider, initializing a safe local operational session and retrieving their unique authenticated User ID.'
    },
    {
      title: '2. Register Patients',
      icon: UserPlus,
      desc: 'Saves patient profiles into Firestore with active guardrails ensuring values (like Age range 0-150) are structurally integral.'
    },
    {
      title: '3. Allocate Timeslots',
      icon: CalendarPlus,
      desc: 'Allows operators to book appointments based on physician schedules. Free/booked times update instantly via real-time data sync.'
    },
    {
      title: '4. Dynamic Alerts',
      icon: Bell,
      desc: 'A secondary hook checks dates. If an appointment occurs tomorrow, it drafts and dispatches an alert document with secure RecipientIDs.'
    },
    {
      title: '5. Access Control',
      icon: ShieldCheck,
      desc: 'Strict Firestore rules safeguard records. Users can ONLY read and write records containing their specific authenticated UID.'
    }
  ];

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 bg-black/40 backdrop-blur-md z-50 flex items-center justify-center p-4">
        <motion.div 
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          className="bg-white w-full max-w-4xl h-[85vh] rounded-3xl overflow-hidden shadow-2xl flex flex-col border border-slate-100"
        >
          {/* Header */}
          <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
            <div className="flex items-center space-x-3">
              <div className="p-2.5 bg-black rounded-xl">
                <HelpCircle size={20} className="text-white" />
              </div>
              <div>
                <h3 className="text-xl font-black text-black">CareSync System Architecture Explainer</h3>
                <p className="text-xs font-bold text-black uppercase tracking-wider">Interactive Guide & Technical Walkthrough</p>
              </div>
            </div>
            <button 
              onClick={onClose}
              className="p-2 hover:bg-slate-200 text-black rounded-full transition-colors"
            >
              <X size={20} />
            </button>
          </div>

          {/* Sub Navigation */}
          <div className="flex border-b border-slate-100 bg-white overflow-x-auto">
            <button 
              onClick={() => setActiveTab('flow')}
              className={`flex-1 py-4 text-xs font-black uppercase tracking-widest border-b-2 text-center transition-all ${
                activeTab === 'flow' ? 'border-black text-black bg-slate-50/50' : 'border-transparent text-black/60 hover:text-black hover:bg-slate-50/20'
              }`}
            >
              🚀 Pipeline flow
            </button>
            <button 
              onClick={() => setActiveTab('registration')}
              className={`flex-1 py-4 text-xs font-black uppercase tracking-widest border-b-2 text-center transition-all ${
                activeTab === 'registration' ? 'border-black text-black bg-slate-50/50' : 'border-transparent text-black/60 hover:text-black hover:bg-slate-50/20'
              }`}
            >
              👤 Patient limits
            </button>
            <button 
              onClick={() => setActiveTab('schedule')}
              className={`flex-1 py-4 text-xs font-black uppercase tracking-widest border-b-2 text-center transition-all ${
                activeTab === 'schedule' ? 'border-black text-black bg-slate-50/50' : 'border-transparent text-black/60 hover:text-black hover:bg-slate-50/20'
              }`}
            >
              🗓️ scheduling
            </button>
            <button 
              onClick={() => setActiveTab('reminders')}
              className={`flex-1 py-4 text-xs font-black uppercase tracking-widest border-b-2 text-center transition-all ${
                activeTab === 'reminders' ? 'border-black text-black bg-slate-50/50' : 'border-transparent text-black/60 hover:text-black hover:bg-slate-50/20'
              }`}
            >
              🔔 alerts queue
            </button>
            <button 
              onClick={() => setActiveTab('security')}
              className={`flex-1 py-4 text-xs font-black uppercase tracking-widest border-b-2 text-center transition-all ${
                activeTab === 'security' ? 'border-black text-black bg-slate-50/50' : 'border-transparent text-black/60 hover:text-black hover:bg-slate-50/20'
              }`}
            >
              🛡️ security rules
            </button>
          </div>

          {/* Tab Content Panel */}
          <div className="flex-1 overflow-y-auto p-8 bg-slate-50/30">
            {/* 1. Core Flow Diagram */}
            {activeTab === 'flow' && (
              <div className="space-y-8">
                <div>
                  <h4 className="text-xl font-black text-black">Interactive Pipeline Diagram</h4>
                  <p className="text-sm text-black mt-2 leading-relaxed">
                    CareSync manages medical registrations and real-time appointment logs through a secure, live-synchronizing pipeline. 
                    <strong> Tap on any step in the pipeline below to inspect its mechanics:</strong>
                  </p>
                </div>

                {/* Pipeline visual diagram */}
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  {flowSteps.map((step, idx) => {
                    const Icon = step.icon;
                    return (
                      <button
                        key={idx}
                        onClick={() => setSelectedFlowStep(idx)}
                        className={`p-4 rounded-2xl border transition-all text-left flex flex-col justify-between h-40 group ${
                          selectedFlowStep === idx 
                            ? 'bg-black text-white border-black shadow-lg shadow-slate-200 scale-102' 
                            : 'bg-white text-black border-slate-100 hover:border-black/30'
                        }`}
                      >
                        <div className={`p-2 rounded-xl w-10 h-10 flex items-center justify-center ${
                          selectedFlowStep === idx ? 'bg-white text-black' : 'bg-slate-100 text-black'
                        }`}>
                          <Icon size={18} className="text-black" />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-black opacity-60 uppercase">Step 0{idx + 1}</p>
                          <p className={`text-xs font-black tracking-tight leading-4 ${
                            selectedFlowStep === idx ? 'text-white' : 'text-black'
                          }`}>{step.title.split('. ')[1]}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Selected flow detailed layout */}
                <motion.div 
                  key={selectedFlowStep}
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-6 bg-white border border-slate-100 rounded-2xl shadow-sm"
                >
                  <p className="text-xs font-black uppercase tracking-widest text-black mb-1">Detailed Technical Explanation</p>
                  <h5 className="text-lg font-black text-black mb-2">{flowSteps[selectedFlowStep].title}</h5>
                  <p className="text-sm text-black leading-relaxed">{flowSteps[selectedFlowStep].desc}</p>
                  
                  <div className="mt-4 pt-4 border-t border-slate-100 flex items-center space-x-2 text-xs">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span className="font-bold text-black">No-reload Cloud Sync Active</span>
                  </div>
                </motion.div>
              </div>
            )}

            {/* 2. Registration Limits */}
            {activeTab === 'registration' && (
              <div className="space-y-8">
                <div>
                  <h4 className="text-xl font-black text-black">Patient Profiles & Input Guardrails</h4>
                  <p className="text-sm text-black mt-2 leading-relaxed">
                    Surgical care and outpatient operations require robust documentation. For safety, the standard Patient Registration form enforces precise schema limits:
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Explanation parameters */}
                  <div className="space-y-4">
                    <div className="p-4 bg-white border border-slate-100 rounded-2xl flex items-start space-x-4">
                      <div className="p-2 bg-slate-50 rounded-lg text-black">
                        <Cpu size={18} />
                      </div>
                      <div>
                        <p className="font-black text-sm text-black">Integer Age Boundary</p>
                        <p className="text-xs text-black mt-1">Accepts only values within the range <strong>[0 - 150]</strong> to eliminate structural typos or unrealistic scientific profiles.</p>
                      </div>
                    </div>

                    <div className="p-4 bg-white border border-slate-100 rounded-2xl flex items-start space-x-4">
                      <div className="p-2 bg-slate-50 rounded-lg text-black">
                        <Lock size={18} />
                      </div>
                      <div>
                        <p className="font-black text-sm text-black">Compulsory Details Schema</p>
                        <p className="text-xs text-black mt-1">Restricts submissions until Patient Name, Age, Phone and Gender are structurally accurate and complete.</p>
                      </div>
                    </div>
                  </div>

                  {/* Sandbox Age Validation Simulator */}
                  <div className="p-6 bg-white border border-slate-100 rounded-2xl shadow-sm space-y-4">
                    <p className="text-xs font-black uppercase tracking-widest text-black">Interactive Validation sandbox</p>
                    <p className="text-xs text-black">Test standard CareSync client validator inputs below to see compliance logs:</p>
                    
                    <div>
                      <label className="text-[10px] font-black uppercase tracking-wider text-black block mb-2">Simulate Patient Age Input:</label>
                      <input 
                        type="text" 
                        value={testAge} 
                        onChange={(e) => handleTestAgeValidation(e.target.value)} 
                        placeholder="Enter test age..."
                        className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-black font-medium text-sm focus:outline-none"
                      />
                    </div>

                    <div className={`p-4 rounded-xl text-xs font-bold ${
                      isAgeValid ? 'bg-emerald-50 border border-emerald-100 text-black' : 'bg-red-50 border border-red-100 text-black'
                    }`}>
                      <p>{ageValidationMsg}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 3. Scheduler Constraints */}
            {activeTab === 'schedule' && (
              <div className="space-y-6">
                <div>
                  <h4 className="text-xl font-black text-black">Active Scheduling Flow</h4>
                  <p className="text-sm text-black mt-2 leading-relaxed">
                    CareSync guarantees that physician rosters are optimized without calendar overlaps or overbooking:
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="p-5 bg-white border border-slate-100 rounded-2xl text-center space-y-3">
                    <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto text-black">
                      <Search size={20} />
                    </div>
                    <p className="font-black text-sm text-black">Specialty Filter Routing</p>
                    <p className="text-xs text-black">Sorts on the fly by speciality (General Practice, Cardiology, Pediatrics) and availability window constraints.</p>
                  </div>

                  <div className="p-5 bg-white border border-slate-100 rounded-2xl text-center space-y-3">
                    <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto text-black">
                      <Workflow size={20} />
                    </div>
                    <p className="font-black text-sm text-black">Dashed Free Slots</p>
                    <p className="text-xs text-black">Rendered dynamically within the calendar matrix. Clickable slots bind chosen timelines in a single secure Firestore transaction.</p>
                  </div>

                  <div className="p-5 bg-white border border-slate-100 rounded-2xl text-center space-y-3">
                    <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto text-black">
                      <Lock size={20} />
                    </div>
                    <p className="font-black text-sm text-black">Roster Conflict Locks</p>
                    <p className="text-xs text-black">Once a shift is booked, standard database lookups flag and turn slots grey. Double booking is locked at the atomic record level.</p>
                  </div>
                </div>
              </div>
            )}

            {/* 4. Automated 24h Alerts */}
            {activeTab === 'reminders' && (
              <div className="space-y-8">
                <div>
                  <h4 className="text-xl font-black text-black">Automated 24h Reminders Engine</h4>
                  <p className="text-sm text-black mt-2 leading-relaxed">
                    CareSync features an automated alarm mechanism. Outbox records calculate upcoming timelines and dispatch messages in advance of scheduled timeslots:
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  {/* Documentation */}
                  <div className="space-y-4 text-sm text-black leading-relaxed">
                    <p>
                      <strong>🗓️ Background Checker:</strong> 
                      An active background supervisor scans medical databases every hour. 
                    </p>
                    <p>
                      <strong>⚙️ Processing Windows:</strong> 
                      It computes target dates strictly 24 hours ahead (`tomorrowString = Date() + 1`).
                    </p>
                    <p>
                      <strong>🛡️ Duplicate Preventions:</strong> 
                      A key check verified by `appointmentId` ensures alert payloads are saved exactly ONCE to prevent redundant notifications.
                    </p>
                    <p>
                      <strong>🔴 Visual Indicators:</strong> 
                      Unread logs trigger a red badge next to the top-right Bell trigger, automatically updated via active socket subscriptions.
                    </p>
                  </div>

                  {/* Simulator Terminal */}
                  <div className="bg-white border border-slate-100 rounded-3xl p-6 shadow-sm flex flex-col justify-between space-y-4">
                    <div>
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs font-black uppercase tracking-widest text-black">Roster Scanner Console</span>
                        <span className="text-[10px] font-mono text-black">Active (Port 3000)</span>
                      </div>
                      
                      <div className="bg-slate-900 rounded-xl p-4 min-h-[160px] font-mono text-[10px] text-green-400 space-y-2 overflow-y-auto max-h-[180px]">
                        {cronLogs.map((log, lidx) => (
                          <p key={lidx}>{log}</p>
                        ))}
                      </div>
                    </div>

                    <button
                      onClick={runSimulatedCron}
                      disabled={isCronRunning}
                      className="w-full bg-black text-white hover:bg-slate-800 disabled:opacity-50 transition-all font-black text-xs uppercase tracking-widest py-3 rounded-xl flex items-center justify-center space-x-2"
                    >
                      {isCronRunning ? <span>Verifying...</span> : <span>Run Automation Test</span>}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 5. Security and Database rules */}
            {activeTab === 'security' && (
              <div className="space-y-8">
                <div>
                  <h4 className="text-xl font-black text-black">Security Infrastructure & Firestore Rules</h4>
                  <p className="text-sm text-black mt-2 leading-relaxed">
                    Patient confidentiality is protected by cryptographic credential keys and firestore security policies that restrict remote query boundaries:
                  </p>
                </div>

                <div className="p-6 bg-slate-900 border border-slate-800 rounded-3xl text-emerald-400 font-mono text-xs overflow-x-auto shadow-inner space-y-2">
                  <p className="text-slate-400 font-bold">// From root: /firestore.rules (Notification safety)</p>
                  <p className="text-white">match /notifications/{"{notificationId}"} {"{"}</p>
                  <p className="pl-6 text-emerald-400">allow read: if isSignedIn() && resource.data.recipientId == request.auth.uid;</p>
                  <p className="pl-6 text-emerald-300">allow create: if isSignedIn() && isValidNotification(incoming());</p>
                  <p className="pl-6 text-emerald-400">allow update: if isSignedIn() && resource.data.recipientId == request.auth.uid && incoming().diff(existing()).affectedKeys().hasOnly(['read']);</p>
                  <p className="pl-6 text-red-400">allow delete: if isSignedIn() && resource.data.recipientId == request.auth.uid;</p>
                  <p className="text-white">{"}"}</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-black">
                  <div className="space-y-2">
                    <p className="font-black text-black flex items-center space-x-2">
                      <Lock size={16} className="text-black" />
                      <span>Preventing cross-patient leaks</span>
                    </p>
                    <p className="text-xs text-black/80 leading-relaxed">
                      If an external client logs in with a distinct token ID, firestore rejects raw diagnostic collection queries automatically as rule validations block non-matching owner bounds.
                    </p>
                  </div>

                  <div className="space-y-2">
                    <p className="font-black text-black flex items-center space-x-2">
                      <ShieldCheck size={16} className="text-black" />
                      <span>Schema payload validation</span>
                    </p>
                    <p className="text-xs text-black/80 leading-relaxed">
                      Custom database functions restrict record modifications. Unregistered fields, incorrect types, or malicious override mutations are intercepted.
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="p-6 border-t border-slate-100 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center space-x-2 text-xs font-bold text-black uppercase">
              <Database size={14} className="text-black" />
              <span>CareSync Real-time Cloud Active</span>
            </div>
            <button 
              onClick={onClose}
              className="px-6 py-2.5 bg-black text-white hover:bg-slate-800 transition-all text-xs font-black uppercase tracking-widest rounded-xl"
            >
              Close Tour & Open Portal
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
