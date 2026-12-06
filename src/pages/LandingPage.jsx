import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Hero from "../components/landing/HeroSection";
import UKShippingRates from "../components/landing/UKShippingRates";
import WhyChooseUs from "../components/landing/WhyChoseUs";
import CTA from "../components/landing/CTA";
import { refreshSession } from "../utils/auth";

const LandingPage = () => {
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    refreshSession().then((session) => {
      if (!active || !session?.user) return;
      navigate(session.user.role === "admin" ? "/admin" : "/dashboard", { replace: true });
    });
    return () => { active = false; };
  }, [navigate]);

  return (
    <div className="w-full">
      <Hero />
      <UKShippingRates />
      <WhyChooseUs />
      <CTA />
    </div>
  );
};

export default LandingPage;
