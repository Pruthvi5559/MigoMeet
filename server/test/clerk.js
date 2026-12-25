export const ClerkProvider = ({ children }) => children;
const user = { id: sessionStorage.fixture||"browser", firstName: sessionStorage.fixture||"Browser" };
const getToken = async () => user.id;
export const useAuth = () => ({
  isLoaded: true,
  isSignedIn: !sessionStorage.signedOut,
  userId: user.id,
  getToken,
});
export const useUser = () => ({ ...useAuth(), user });
export const SignIn = () => "Fixture sign-in";
export const SignUp = UserButtonFixture;
export const UserButton = UserButtonFixture;
export const PricingTable = UserButtonFixture;
function UserButtonFixture() {
  return null;
}

export const useClerk = () => ({
  openUserProfile: () => {
    window.openedProfile = true;
  },
});
