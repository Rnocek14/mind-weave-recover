/**
 * PatientTabBar — Shared bottom navigation for patient pages
 * Used on /today, /practice, and /progress
 */

import { useNavigate, useLocation } from 'react-router-dom';
import { Home, Gamepad2, BarChart3, Moon, Sun, LogOut, Settings, Sparkles } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useAuth } from '@/hooks/useAuth';
import { useKidsMode } from '@/contexts/KidsModeContext';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';

const TABS = [
  { id: 'home', icon: Home, label: 'Home', path: '/today' },
  { id: 'practice', icon: Gamepad2, label: 'Practice', path: '/practice' },
  { id: 'progress', icon: BarChart3, label: 'My Progress', path: '/progress' },
] as const;

export function PatientTabBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, setTheme } = useTheme();
  const { signOut } = useAuth();
  const { kidsMode, setKidsMode } = useKidsMode();

  const handleLogout = async () => {
    await signOut();
    navigate('/auth', { replace: true });
  };

  const currentTab = location.pathname === '/practice' ? 'practice'
    : location.pathname === '/progress' ? 'progress'
    : 'home';

  const isDark = theme === 'dark';

  return (
    <>
      {/* Floating logout — sits above practice settings */}
      <button
        type="button"
        onClick={handleLogout}
        aria-label="Log out"
        className="fixed bottom-32 right-4 z-50 h-11 w-11 rounded-full bg-card border border-border shadow-card flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-accent/30 active:scale-95 transition-all"
      >
        <LogOut className="h-5 w-5" />
      </button>

      {/* Patients use their own navigation, not AppHeader's settings menu. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Practice settings"
            className="fixed bottom-20 right-4 z-50 h-11 rounded-full bg-card border border-border shadow-card flex items-center justify-center gap-1.5 px-3 text-foreground hover:bg-accent/30 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Settings className="h-5 w-5" aria-hidden="true" />
            <span className="text-sm font-medium">Settings</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" sideOffset={8} className="w-64 z-[60]">
          <DropdownMenuLabel>Practice settings</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuCheckboxItem
            checked={kidsMode}
            onCheckedChange={setKidsMode}
            className="min-h-12 cursor-pointer"
            aria-label="Kids Mode"
          >
            <Sparkles className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <span className="block font-medium">Kids Mode</span>
              <span className="block text-xs text-muted-foreground">Playful colors and games</span>
            </span>
          </DropdownMenuCheckboxItem>
          <DropdownMenuCheckboxItem
            checked={isDark}
            onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
            className="min-h-12 cursor-pointer"
          >
            {isDark ? <Sun className="mr-2 h-4 w-4" aria-hidden="true" /> : <Moon className="mr-2 h-4 w-4" aria-hidden="true" />}
            Dark mode
          </DropdownMenuCheckboxItem>
        </DropdownMenuContent>
      </DropdownMenu>


      <div className="fixed bottom-0 left-0 right-0 bg-card border-t border-border safe-area-bottom z-40">
      <div className="flex justify-around max-w-lg mx-auto">
        {TABS.map(({ id, icon: Icon, label, path }) => (
          <button
            key={id}
            onClick={() => navigate(path)}
            className={cn(
              'flex-1 flex flex-col items-center py-3 min-h-[60px] transition-all duration-150 touch-manipulation select-none relative',
              'active:scale-95 active:bg-accent/30',
              currentTab === id
                ? 'text-primary font-bold'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {currentTab === id && (
              <span className="absolute top-0 left-1/2 -translate-x-1/2 w-14 h-1 bg-primary rounded-b-full transition-all" />
            )}
            <Icon className={cn(
              'transition-all duration-150',
              currentTab === id ? 'w-7 h-7' : 'w-6 h-6'
            )} />
            <span className={cn(
              'font-medium mt-1 transition-all duration-150',
              currentTab === id ? 'text-sm' : 'text-xs'
            )}>
              {label}
            </span>
          </button>
        ))}
      </div>
    </div>
    </>
  );
}
