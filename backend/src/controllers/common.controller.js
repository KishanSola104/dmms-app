const AcademicYearInfo = require('../models/academicYearInfo.model');
const NotificationInfo = require('../models/notificationInfo.model');
const EmployeeInfo = require('../models/employeeInfo.model');
const UserInfo = require('../models/userInfo.model');
const SchoolInfo = require('../models/schoolInfo.model');
const HeadTeacherService = require('../services/headTeacher.service');
const TeacherService = require('../services/teacher.service');
const OfficeResultsService = require('../services/officeResults.service');
const NotificationService = require('../services/notification.service');
const RestartService = require('../services/restart.service');

class CommonController {
  /**
   * Get Academic Years for the authenticated school
   */
  static async getAcademicYears(req, res, next) {
    try {
      const schoolId = req.user ? req.user.schoolId : (req.school ? req.school.schoolId : null);
      if (!schoolId) {
        return res.status(400).json({ success: false, message: 'School identification missing.' });
      }

      const years = await AcademicYearInfo.find({ schoolId })
        .sort({ isCurrent: -1, startDate: -1 });

      return res.json({
        success: true,
        academicYears: years,
        currentYear: years.find(y => y.isCurrent) || years[0] || null
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Validate Viewing Academic Year Selection (NEVER mutates school-wide active year isCurrent)
   */
  static async switchAcademicYear(req, res, next) {
    try {
      const { yearId } = req.body || {};
      const schoolId = req.user.schoolId;

      if (!yearId) {
        return res.status(400).json({ success: false, message: 'Academic Year ID is required.' });
      }

      const selectedYear = await AcademicYearInfo.findOne({ _id: yearId, schoolId }).lean();
      if (!selectedYear) {
        return res.status(404).json({ success: false, message: 'Academic year not found for this school.' });
      }

      const currentYear = await AcademicYearInfo.findOne({ schoolId, isCurrent: true }).lean();

      return res.json({
        success: true,
        viewOnly: true,
        message: `Viewing academic year ${selectedYear.yearName || selectedYear.yearCode}.`,
        selectedYear,
        activeYear: selectedYear,
        schoolCurrentYear: currentYear || selectedYear
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get Notifications for the current user/role/school (with accurate total unreadCount & per-user isolation)
   */
  static async getNotifications(req, res, next) {
    try {
      const audienceFilter = NotificationService.buildAudienceFilter(req.user);
      const limitNum = Math.max(1, Math.min(100, parseInt(req.query.limit, 10) || 50));
      const unreadOnly = String(req.query.unreadOnly || '').toLowerCase() === 'true';

      const listQuery = unreadOnly ? { ...audienceFilter, isRead: false } : audienceFilter;

      const [notifications, unreadCount] = await Promise.all([
        NotificationInfo.find(listQuery)
          .sort({ createdAt: -1 })
          .limit(limitNum)
          .lean(),
        NotificationInfo.countDocuments({
          ...audienceFilter,
          isRead: false
        })
      ]);

      return res.json({
        success: true,
        notifications,
        unreadCount
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Mark single notification as read (scoped to current user's audience)
   */
  static async markNotificationRead(req, res, next) {
    try {
      const { id } = req.params;
      const audienceFilter = NotificationService.buildAudienceFilter(req.user);
      const notification = await NotificationInfo.findOne({
        _id: id,
        ...audienceFilter
      });

      if (!notification) {
        return res.status(404).json({ success: false, message: 'Notification not found.' });
      }

      notification.isRead = true;
      notification.readAt = new Date();
      await notification.save();

      const unreadCount = await NotificationInfo.countDocuments({
        ...audienceFilter,
        isRead: false
      });

      return res.json({ success: true, message: 'Notification marked as read.', unreadCount });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Mark all notifications as read (scoped strictly to current user's audience)
   */
  static async markAllNotificationsRead(req, res, next) {
    try {
      const audienceFilter = NotificationService.buildAudienceFilter(req.user);

      await NotificationInfo.updateMany(
        {
          ...audienceFilter,
          isRead: false
        },
        {
          $set: { isRead: true, readAt: new Date() }
        }
      );

      return res.json({ success: true, message: 'All notifications marked as read.', unreadCount: 0 });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Get dynamic role-specific dashboard statistics
   */
  static async getDashboardStats(req, res, next) {
    try {
      const { schoolId, roleCode } = req.user;
      const school = await SchoolInfo.findOne({ schoolId });

      // Count staff members in this school
      const totalEmployees = await EmployeeInfo.countDocuments({ schoolId });
      const totalUsers = await UserInfo.countDocuments({ schoolId });
      const academicYears = await AcademicYearInfo.find({ schoolId }).lean();
      const activeAcademicYear = academicYears.find(y => y.isCurrent) || academicYears[0] || null;
      const requestedAyId = req.query.academicYearId;
      const viewedAcademicYear =
        (requestedAyId && academicYears.find(y => String(y._id) === String(requestedAyId))) ||
        activeAcademicYear;

      let roleSpecificData = {};

      if (roleCode === 'ADMIN') {
        const isViewingOtherYear =
          viewedAcademicYear &&
          activeAcademicYear &&
          String(viewedAcademicYear._id) !== String(activeAcademicYear._id);
        roleSpecificData = {
          roleTitle: 'School Administrator Portal',
          stats: [
            { title: 'Total Registered Staff', value: totalEmployees, icon: 'Users', color: 'blue' },
            { title: 'Active User Accounts', value: totalUsers, icon: 'ShieldCheck', color: 'emerald' },
            { title: 'Contact Persons', value: school ? school.contactPersons.length : 0, icon: 'Phone', color: 'indigo' },
            {
              title: isViewingOtherYear ? 'Viewed Academic Year' : 'Active Academic Year',
              value: viewedAcademicYear ? viewedAcademicYear.yearCode : 'N/A',
              icon: 'Calendar',
              color: 'amber'
            }
          ],
          schoolProfile: {
            schoolName: school.schoolName,
            schoolId: school.schoolId,
            establishedYear: school.establishedYear,
            email: school.email,
            mobileNumber: school.mobileNumber,
            address: school.address,
            contactPersons: school.contactPersons
          },
          quickActions: [
            { name: 'Update School Password', path: '/change-password', tab: 'school' },
            { name: 'Manage My Profile', path: '/profile' },
            { name: 'System Security Settings', path: '/change-password' }
          ]
        };
      } else if (roleCode === 'HEAD_TEACHER') {
        const htData = await HeadTeacherService.getDashboardStats({
          schoolId,
          academicYearId: viewedAcademicYear ? viewedAcademicYear._id : null
        });
        roleSpecificData = {
          roleTitle: 'Head Teacher Academic Portal',
          stats: [
            { title: 'Total Students', value: htData.stats.totalStudents, icon: 'Users', color: 'blue' },
            { title: 'Faculty Teachers', value: htData.stats.totalTeachers, icon: 'GraduationCap', color: 'purple' },
            { title: 'Total Classes', value: htData.stats.totalClasses, icon: 'BookOpen', color: 'indigo' },
            { title: 'Total Sections', value: htData.stats.totalSections, icon: 'Layers', color: 'emerald' },
            { title: 'Total Subjects', value: htData.stats.totalSubjects, icon: 'FileText', color: 'amber' },
            { title: 'Active Assignments', value: htData.stats.totalActiveTeacherAssignments, icon: 'CheckCircle', color: 'blue' }
          ],
          ...htData
        };
      } else if (roleCode === 'TEACHER') {
        const teacherData = await TeacherService.getDashboardData({
          user: req.user,
          academicYearId: viewedAcademicYear ? viewedAcademicYear._id : null
        });
        const cards = teacherData?.summaryCards || {};
        roleSpecificData = {
          roleTitle: 'Teacher Teaching & Assessment Portal',
          stats: [
            { title: 'Assigned Classes/Sections', value: cards.totalAssignedClassesSections ?? 0, icon: 'BookOpen', color: 'blue' },
            { title: 'Assigned Subjects', value: cards.totalAssignedSubjects ?? 0, icon: 'Layers', color: 'emerald' },
            { title: 'Submitted Marks', value: cards.submittedMarks ?? 0, icon: 'CheckCircle', color: 'indigo' },
            { title: 'Academic Term', value: viewedAcademicYear ? viewedAcademicYear.yearCode : 'N/A', icon: 'Calendar', color: 'amber' }
          ],
          ...teacherData
        };
      } else if (roleCode === 'OFFICE_STAFF') {
        const officeStats = await OfficeResultsService.getOfficeDashboard({
          user: req.user,
          academicYearId: viewedAcademicYear ? viewedAcademicYear._id : null
        });
        roleSpecificData = {
          roleTitle: 'Office & Administrative Staff Portal',
          ...officeStats
        };
      }

      return res.json({
        success: true,
        academicYear: viewedAcademicYear,
        activeAcademicYear,
        ...roleSpecificData
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * Controlled Restart Application Endpoint (All 4 authenticated user roles)
   */
  static async getRestartStatus(req, res, next) {
    try {
      return res.json({
        success: true,
        ...RestartService.getStatus()
      });
    } catch (error) {
      next(error);
    }
  }

  static async restartApplication(req, res, next) {
    try {
      const result = await RestartService.requestRestart({ user: req.user });
      return res.status(202).json(result);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = CommonController;
