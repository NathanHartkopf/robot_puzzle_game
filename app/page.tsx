import { DriveApp } from "./drive-app";

export default function HomePage() {
  const liveCamUrl = process.env.NEXT_PUBLIC_LIVE_CAM_URL?.trim() ?? "";
  const driveUrl = process.env.NEXT_PUBLIC_ROBOT_DRIVE_URL?.trim() ?? "";

  return <DriveApp liveCamUrl={liveCamUrl} driveUrl={driveUrl} />;
}
