import { Routes, Route } from "react-router-dom";
import Landing from "@/pages/Landing";
import Book from "@/pages/Book";
import Token from "@/pages/Token";
import Track from "@/pages/Track";
import StaffLogin from "@/pages/StaffLogin";
import DoctorDashboard from "@/pages/DoctorDashboard";
import AdminConsole from "@/pages/AdminConsole";

// One <Route> per page in src/pages; BrowserRouter already wraps this in main.tsx.
export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/book" element={<Book />} />
      <Route path="/token/:id" element={<Token />} />
      <Route path="/track" element={<Track />} />
      <Route path="/staff" element={<StaffLogin />} />
      <Route path="/doctor" element={<DoctorDashboard />} />
      <Route path="/admin" element={<AdminConsole />} />
      <Route path="*" element={<Landing />} />
    </Routes>
  );
}
