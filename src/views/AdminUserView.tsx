"use client";

import { useState, useEffect } from 'react';
import { Shield, ShieldAlert, User, MoreVertical, Search, Check, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

interface UserData {
  id: string;
  username: string;
  email: string;
  role: number;
  createdAt: string;
  avatar?: string;
}

export function AdminUserView() {
  const [users, setUsers] = useState<UserData[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    fetchUsers();
  }, []);

  const fetchUsers = async () => {
    try {
      const res = await fetch('/api/admin/users');
      const data = await res.json();
      if (res.ok) setUsers(data);
    } catch (error) {
      toast.error("Không thể tải danh sách người dùng");
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = async (userId: string, newRole: number) => {
    setUpdatingId(userId);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, role: newRole })
      });
      if (res.ok) {
        toast.success("Đã cập nhật quyền hạn thành công");
        setUsers(users.map(u => u.id === userId ? { ...u, role: newRole } : u));
      } else {
        toast.error("Lỗi khi cập nhật quyền hạn");
      }
    } catch (error) {
      toast.error("Lỗi hệ thống");
    } finally {
      setUpdatingId(null);
    }
  };

  const filteredUsers = users.filter(u => 
    u.username.toLowerCase().includes(searchQuery.toLowerCase()) || 
    u.email.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const getRoleBadge = (role: number) => {
    switch(role) {
      case 2: return <span className="px-3 py-1 bg-red-100 text-red-600 rounded-full text-xs font-black uppercase flex items-center w-fit gap-1"><ShieldAlert className="w-3 h-3" /> Chủ sở hữu</span>;
      case 1: return <span className="px-3 py-1 bg-indigo-100 text-nebula rounded-full text-xs font-black uppercase flex items-center w-fit gap-1"><Shield className="w-3 h-3" /> Quản trị viên</span>;
      default: return <span className="px-3 py-1 bg-gray-100 text-gray-600 rounded-full text-xs font-black uppercase flex items-center w-fit gap-1"><User className="w-3 h-3" /> Thành viên</span>;
    }
  };

  return (
    <div className="space-y-12 animate-in fade-in slide-in-from-bottom-8 duration-1000">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-8 mb-4">
        <div>
          <h1 className="text-4xl font-black text-[#1A0A14] tracking-tighter uppercase font-display italic">User command</h1>
          <p className="text-[#9D5E7B] font-bold uppercase tracking-[0.3em] text-[10px] mt-1">Quản trị các thực thể trên toàn hệ thống</p>
        </div>
        
        <div className="relative w-full md:w-96 group">
          <input
            type="text"
            placeholder="Truy vấn danh tính người dùng..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full pl-14 pr-8 py-4 bg-white border border-pink-200 rounded-[1.8rem] outline-none focus:border-[#E91E8C] text-[#1A0A14] shadow-[0_4px_16px_rgba(233,30,140,0.06)] transition-all font-bold placeholder:text-pink-300"
          />
          <Search className="absolute left-5 top-1/2 -translate-y-1/2 w-5 h-5 text-pink-300 group-focus-within:text-[#E91E8C] transition-colors" />
        </div>
      </div>

      <div className="bg-[#FDF2F8] rounded-[3.5rem] border border-pink-100 shadow-[0_8px_40px_rgba(233,30,140,0.08)] overflow-hidden relative group">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#E91E8C]/10 blur-[120px] rounded-full pointer-events-none" />
        <div className="absolute -bottom-32 -left-32 w-80 h-80 bg-[#F472B6]/10 blur-[100px] rounded-full pointer-events-none" />
        
        {loading ? (
          <div className="p-32 flex flex-col items-center justify-center space-y-8 relative z-10">
            <div className="relative">
               <Loader2 className="w-16 h-16 text-[#E91E8C] animate-spin" />
               <div className="absolute inset-0 bg-[#E91E8C]/20 blur-2xl animate-pulse" />
            </div>
            <p className="text-xs font-black text-[#9D5E7B] uppercase tracking-[0.4em] animate-pulse">Đang đồng bộ cơ sở dữ liệu nhân dạng...</p>
          </div>
        ) : (
          <div className="overflow-x-auto relative z-10">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FFF5F9] border-b border-pink-100">
                  <th className="px-10 py-8 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em]">Thực thể (User)</th>
                  <th className="px-10 py-8 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em]">Cấp độ quyền hạn</th>
                  <th className="px-10 py-8 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em]">Chu kỳ khởi tạo</th>
                  <th className="px-10 py-8 text-[10px] font-black text-[#9D5E7B] uppercase tracking-[0.4em] text-right">Điều phối</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-pink-100">
                {filteredUsers.map((user) => (
                  <tr key={user.id} className="group/row hover:bg-white transition-colors">
                    <td className="px-10 py-8">
                      <div className="flex items-center space-x-6">
                        <div className="w-16 h-16 rounded-[1.5rem] bg-[#FFF5F9] flex items-center justify-center font-black text-[#E91E8C] text-xl border border-pink-200 shadow-sm relative overflow-hidden group/avatar">
                          {user.avatar ? (
                            <img src={user.avatar} alt={user.username} className="w-full h-full object-cover" />
                          ) : (
                            <span className="relative z-10">{user.username.charAt(0)}</span>
                          )}
                          <div className="absolute inset-0 bg-[#E91E8C]/10 opacity-0 group-hover/avatar:opacity-100 transition-opacity" />
                        </div>
                        <div>
                          <p className="font-black text-[#1A0A14] text-lg tracking-tight group-hover/row:text-[#E91E8C] transition-colors uppercase italic font-display">{user.username}</p>
                          <p className="text-[10px] text-[#9D5E7B] font-black uppercase tracking-widest mt-1">{user.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-10 py-8">
                       <div className="transform group-hover/row:scale-110 transition-transform origin-left duration-500">
                          {user.role === 2 ? (
                            <span className="px-4 py-1.5 bg-rose-50 text-rose-500 rounded-full text-[10px] font-black uppercase tracking-widest flex items-center w-fit gap-2 border border-rose-200 shadow-sm">
                               <ShieldAlert className="w-3.5 h-3.5" /> Chủ sở hữu
                            </span>
                          ) : user.role === 1 ? (
                            <span className="px-4 py-1.5 bg-[#FDF2F8] text-[#E91E8C] rounded-full text-[10px] font-black uppercase tracking-widest flex items-center w-fit gap-2 border border-pink-200 shadow-sm">
                               <Shield className="w-3.5 h-3.5" /> Quản trị viên
                            </span>
                          ) : (
                            <span className="px-4 py-1.5 bg-white text-[#9D5E7B] rounded-full text-[10px] font-black uppercase tracking-widest flex items-center w-fit gap-2 border border-pink-200 shadow-sm">
                               <User className="w-3.5 h-3.5" /> Thành viên
                            </span>
                          )}
                       </div>
                    </td>
                    <td className="px-10 py-8">
                      <p className="text-sm font-bold text-[#6B2D50] tracking-tight">
                        {new Date(user.createdAt).toLocaleDateString('vi-VN')}
                      </p>
                    </td>
                    <td className="px-10 py-8 text-right">
                      {updatingId === user.id ? (
                        <Loader2 className="w-6 h-6 animate-spin ml-auto text-[#E91E8C]" />
                      ) : (
                        <div className="flex items-center justify-end space-x-4">
                           <div className="relative group/select">
                              <select 
                                value={user.role}
                                aria-label={`Vai trò của ${user.username}`}
                                onChange={(e) => handleRoleChange(user.id, Number(e.target.value))}
                                className="text-[10px] font-black bg-white text-[#9D5E7B] border border-pink-200 rounded-xl px-4 py-2 outline-none focus:border-[#E91E8C] cursor-pointer appearance-none uppercase tracking-widest pr-8 hover:bg-[#FDF2F8] transition-all shadow-sm"
                              >
                                <option value={0} className="bg-white border-none">Thành viên</option>
                                <option value={1} className="bg-white border-none">Quản trị viên</option>
                                <option value={2} className="bg-white border-none">Chủ sở hữu</option>
                              </select>
                              <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-pink-300">
                                 <MoreVertical className="w-3 h-3 rotate-90" />
                              </div>
                           </div>
                           <button type="button" aria-label={`Tùy chọn tài khoản ${user.username}`} title="Tùy chọn" className="p-3 text-[#9D5E7B] hover:text-[#E91E8C] hover:bg-[#FDF2F8] rounded-2xl transition-all active:scale-90 border border-transparent hover:border-pink-200">
                             <MoreVertical className="w-5 h-5" />
                           </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            
            {filteredUsers.length === 0 && (
               <div className="py-24 text-center">
                  <div className="w-20 h-20 bg-white border border-pink-200 rounded-[1.5rem] flex items-center justify-center mx-auto mb-6 text-pink-300 shadow-sm">
                     <Search className="w-10 h-10" />
                  </div>
                  <p className="text-[#9D5E7B] font-black uppercase tracking-[0.3em] text-xs">Không tìm thấy thực thể tương ứng</p>
               </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
