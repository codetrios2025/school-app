import { useDispatch } from "react-redux";
import { logout } from "../../features/auth/authSlice";
import { useNavigate } from "react-router-dom";
import { FiLogOut } from "react-icons/fi";
import IconButton from "../UI/IconButton";

export default function Logout() {
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const handleLogout = () => {
    dispatch(logout());
    navigate("/");
  };

  return (
    <IconButton
      icon={<FiLogOut aria-hidden="true" />}
      aria-label="Log out"
      variant="danger"
      onClick={handleLogout}
    />
  );
}
