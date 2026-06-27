import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import membersRouter from "./members.js";
import attendanceRouter from "./attendance.js";
import hikvisionRouter from "./hikvision.js";

const router: IRouter = Router();

router.use(healthRouter);
router.use(membersRouter);
router.use(attendanceRouter);
router.use(hikvisionRouter);

export default router;
