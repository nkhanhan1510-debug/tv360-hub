import { useState } from 'react';
import { FlaskConical, LogIn } from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui';
import { StaffAvatar } from '@/components/shared';
import { useCollection } from '@/data/store';
import { SYSTEM_ROLE_LABEL } from '@/types';
import { useAuth } from './AuthContext';

function Brand() {
  return (
    <div className="mb-6 flex flex-col items-center gap-2 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-base font-bold text-white">360</div>
      <h1 className="text-xl font-bold">TV360 Sports Content Hub</h1>
      <p className="text-sm text-fg-muted">Quản lý lịch trực, phân công & sản xuất nội dung Thể thao</p>
    </div>
  );
}

function DemoLogin() {
  const { loginAsStaff } = useAuth();
  const staff = useCollection('staff').filter((s) => s.status !== 'left');
  return (
    <>
      <div className="mb-4 flex items-center gap-2 rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-xs">
        <FlaskConical size={16} className="shrink-0 text-warning" />
        <span>
          <b>Chế độ demo</b> — dữ liệu lưu trên trình duyệt (localStorage). Chọn một thành viên để đăng nhập.
        </span>
      </div>
      <div className="grid gap-2">
        {staff.map((s) => (
          <button
            key={s.id}
            onClick={() => loginAsStaff(s.id)}
            className="focus-ring flex items-center gap-3 rounded-lg border border-border px-3 py-2.5 text-left transition-colors hover:border-primary hover:bg-primary-soft/50"
          >
            <StaffAvatar staff={s} size="md" />
            <div className="min-w-0 flex-1">
              <div className="font-medium">{s.displayName}</div>
              <div className="truncate text-xs text-fg-muted">{s.fullName}</div>
            </div>
            <Badge variant={s.systemRole === 'admin' ? 'primary' : 'default'}>{SYSTEM_ROLE_LABEL[s.systemRole]}</Badge>
          </button>
        ))}
        {staff.length === 0 && <p className="text-center text-sm text-fg-muted">Chưa có thành viên nào.</p>}
      </div>
    </>
  );
}

function SupabaseLogin() {
  const { signInWithPassword, signInWithGoogle, authEmail, currentStaff, logout } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (authEmail && !currentStaff) {
    return (
      <div className="space-y-3 text-center text-sm">
        <p>
          Tài khoản <b>{authEmail}</b> chưa được liên kết với thành viên nào. Vui lòng liên hệ Admin để được thêm vào hệ thống.
        </p>
        <Button variant="secondary" onClick={() => void logout()}>
          Đăng xuất
        </Button>
      </div>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await signInWithPassword(email, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-3">
      <Input label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
      <Input label="Mật khẩu" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
      {error && <p className="text-xs text-danger">{error}</p>}
      <Button type="submit" className="w-full" loading={busy} icon={<LogIn size={16} />}>
        Đăng nhập
      </Button>
      <div className="flex items-center gap-2 text-xs text-fg-muted">
        <div className="h-px flex-1 bg-border" /> hoặc <div className="h-px flex-1 bg-border" />
      </div>
      <Button
        variant="outline"
        className="w-full"
        onClick={() => signInWithGoogle().catch((err: Error) => setError(err.message))}
      >
        Đăng nhập với Google
      </Button>
    </form>
  );
}

export default function LoginPage() {
  const { mode } = useAuth();
  return (
    <div className="flex min-h-full items-center justify-center bg-bg-muted p-4">
      <Card className="w-full max-w-md p-6">
        <Brand />
        {mode === 'local' ? <DemoLogin /> : <SupabaseLogin />}
      </Card>
    </div>
  );
}
