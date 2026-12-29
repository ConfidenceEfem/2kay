import { BrowserRouter, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import ProtectedRoute from "./components/ProtectedRoute";
import RouteEffects from "./components/RouteEffects";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Send from "./pages/Send";
import GiftComplete from "./pages/GiftComplete";
import Dashboard from "./pages/Dashboard";
import Claim from "./pages/Claim";
import Verify from "./pages/Verify";
import Withdraw from "./pages/Withdraw";
import { ClaimError, ClaimSuccess } from "./pages/ClaimResult";
import NotFound from "./pages/NotFound";
import History from "./pages/History";
import Share from "./pages/Share";
import Campaign from "./pages/Campaign";
import Fundraisers from "./pages/Fundraisers";
import NewFundraiser from "./pages/NewFundraiser";
import Pin from "./pages/Pin";
import BulkComplete from "./pages/BulkComplete";
import BulkSend from "./pages/BulkSend";
import Admin from "./pages/Admin";

export default function App() {
  return (
    <BrowserRouter>
      <RouteEffects />
      <Routes>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/send" element={<Send />} />
          <Route path="/to/:platform/:handle" element={<Send />} />
          <Route path="/share" element={<Share />} />
          <Route path="/share/:platform/:handle" element={<Share />} />
          <Route path="/c/:slug" element={<Campaign />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/claim" element={<Claim />} />
          <Route path="/claim/success" element={<ClaimSuccess />} />
          <Route path="/claim/error" element={<ClaimError />} />
          <Route path="/gift/complete" element={<GiftComplete />} />
          <Route path="/gift/bulk-complete" element={<BulkComplete />} />
          <Route element={<ProtectedRoute />}>
          <Route path="/send/bulk" element={<BulkSend />} />
            <Route path="/dashboard" element={<Dashboard />} />
            <Route path="/pin" element={<Pin />} />
            <Route path="/verify" element={<Verify />} />
            <Route path="/fundraisers" element={<Fundraisers />} />
            <Route path="/fundraisers/new" element={<NewFundraiser />} />
            <Route path="/history" element={<History />} />
            <Route path="/withdraw" element={<Withdraw />} />
            <Route path="/admin" element={<Admin />} />
          </Route>
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}