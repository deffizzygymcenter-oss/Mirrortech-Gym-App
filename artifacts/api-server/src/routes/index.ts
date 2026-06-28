import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import membersRouter from "./members.js";
import attendanceRouter from "./attendance.js";
import hikvisionRouter from "./hikvision.js";
import notificationsRouter from "./notifications.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(membersRouter);
router.use(attendanceRouter);
router.use(hikvisionRouter);
router.use(notificationsRouter);

export default router;
