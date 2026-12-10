export interface PasswordCheckItem {
  id: "length" | "lower" | "upper" | "numberOrSymbol";
  label: string;
  passed: boolean;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
  tone: "idle" | "weak" | "fair" | "good" | "strong";
  checks: PasswordCheckItem[];
  isAcceptable: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks: PasswordCheckItem[] = [
    { id: "length", label: "Tối thiểu 8 ký tự", passed: password.length >= 8 },
    { id: "lower", label: "Có chữ thường (a-z)", passed: /[a-z]/.test(password) },
    { id: "upper", label: "Có chữ hoa (A-Z)", passed: /[A-Z]/.test(password) },
    {
      id: "numberOrSymbol",
      label: "Có số hoặc ký tự đặc biệt",
      passed: /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?`~]/.test(password),
    },
  ];

  if (!password) {
    return {
      score: 0,
      label: "Chưa nhập mật khẩu",
      tone: "idle",
      checks,
      isAcceptable: false,
    };
  }

  const passedCount = checks.filter((c) => c.passed).length as 0 | 1 | 2 | 3 | 4;
  const isAcceptable = password.length >= 8 && password.length <= 128;

  if (password.length < 8 || passedCount <= 1) {
    return { score: 1, label: "Yếu", tone: "weak", checks, isAcceptable };
  }
  if (passedCount === 2) {
    return { score: 2, label: "Trung bình", tone: "fair", checks, isAcceptable };
  }
  if (passedCount === 3) {
    return { score: 3, label: "Khá mạnh", tone: "good", checks, isAcceptable };
  }
  return { score: 4, label: "Rất mạnh", tone: "strong", checks, isAcceptable };
}
