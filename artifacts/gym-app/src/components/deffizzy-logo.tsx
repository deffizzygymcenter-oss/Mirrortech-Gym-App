import deffizzyLogo from "@/assets/deffizzy-logo.png";

interface DeffizzyLogoProps {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  animate?: boolean;
}

const sizeMap = {
  sm: "h-9 w-9",
  md: "h-12 w-12",
  lg: "h-28 w-28",
  xl: "h-36 w-36",
};

export function DeffizzyLogo({ size = "md", className = "", animate = true }: DeffizzyLogoProps) {
  return (
    <div className={`relative inline-flex items-center justify-center ${sizeMap[size]} ${className}`}>
      {/* Outer glow ring — pulses */}
      {animate && (
        <>
          <span
            className="absolute inset-0 rounded-full"
            style={{
              background: "radial-gradient(circle, rgba(220,38,38,0.35) 0%, transparent 70%)",
              animation: "deffizzy-pulse 2.4s ease-in-out infinite",
            }}
          />
          <span
            className="absolute inset-0 rounded-full"
            style={{
              background: "radial-gradient(circle, rgba(220,38,38,0.18) 0%, transparent 65%)",
              animation: "deffizzy-pulse 2.4s ease-in-out infinite 1.2s",
            }}
          />
        </>
      )}

      {/* Logo image */}
      <img
        src={deffizzyLogo}
        alt="Deffizzy Gym"
        className="relative z-10 h-full w-full object-contain"
        style={
          animate
            ? {
                animation: "deffizzy-breathe 3s ease-in-out infinite",
                filter: "drop-shadow(0 0 10px rgba(220,38,38,0.7)) drop-shadow(0 0 22px rgba(220,38,38,0.35))",
              }
            : {
                filter: "drop-shadow(0 0 8px rgba(220,38,38,0.5))",
              }
        }
      />

      <style>{`
        @keyframes deffizzy-pulse {
          0%, 100% { opacity: 0.5; transform: scale(0.95); }
          50%       { opacity: 1;   transform: scale(1.12); }
        }
        @keyframes deffizzy-breathe {
          0%, 100% { transform: scale(1);    filter: drop-shadow(0 0 8px rgba(220,38,38,0.6)) drop-shadow(0 0 18px rgba(220,38,38,0.3)); }
          50%       { transform: scale(1.04); filter: drop-shadow(0 0 14px rgba(220,38,38,0.9)) drop-shadow(0 0 30px rgba(220,38,38,0.5)); }
        }
        @keyframes deffizzy-spin-in {
          0%   { opacity: 0; transform: scale(0.6) rotate(-12deg); }
          60%  { transform: scale(1.06) rotate(2deg); }
          100% { opacity: 1; transform: scale(1) rotate(0deg); }
        }
        .deffizzy-logo-enter {
          animation: deffizzy-spin-in 0.6s cubic-bezier(0.34,1.56,0.64,1) both;
        }
      `}</style>
    </div>
  );
}
