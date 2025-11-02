// server/routes/applications.js
import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import path from 'path';
import { createClient } from '@supabase/supabase-js';
import documentService from '../services/documentService.js';
import scoringService from '../services/scoringService.js';

// Initialize Supabase client
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY
);

// Configure multer
const upload = multer({
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = /pdf|doc|docx/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    if (mimetype && extname) {
      return cb(null, true);
    } else {
      cb(new Error('Only PDF and DOC/DOCX files are allowed'));
    }
  }
});

// Helper: Upload to Supabase Storage
const uploadToStorage = async (bucket, fileName, fileBuffer) => {
  const { data, error } = await supabase.storage
    .from(bucket)
    .upload(fileName, fileBuffer, {
      contentType: 'application/octet-stream',
      upsert: false
    });
  if (error) throw error;
  return data.path;
};

const router = express.Router();

router.post(
  '/',
  upload.fields([
    { name: 'coverLetterPath', maxCount: 1 },
    { name: 'teachingStatement', maxCount: 1 },
    { name: 'researchStatement', maxCount: 1 },
    { name: 'cvPath', maxCount: 1 },
    { name: 'otherPublications', maxCount: 1 }
  ]),
  async (req, res) => {
    try {
      const {
        position,
        department,
        branch,
        first_name,
        middle_name,
        last_name,
        email,
        phone,
        address,
        highest_degree,
        university,
        graduation_year,
        previous_positions,
        years_of_experience,
        gender,
        date_of_birth,
        nationality,
        teachingExperiences = [],
        researchExperiences = [],
        researchInfo = {},
        user_id
      } = req.body;

      // ✅ Authentication check moved inside route
      if (!user_id) {
        return res.status(401).json({ error: 'Authentication required' });
      }

      if (!first_name || !last_name || !email || !position || !department) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      // Insert main application
      const { data: appData, error: appError } = await supabase
        .from('faculty_applications')
        .insert([{
          position,
          department,
          branch,
          first_name,
          middle_name,
          last_name,
          email,
          phone,
          address,
          highest_degree,
          university,
          graduation_year,
          previous_positions,
          years_of_experience,
          gender,
          date_of_birth,
          nationality,
          user_id
        }])
        .select()
        .single();

      if (appError) throw appError;

      const applicationId = appData.id;
      const docPaths = {};

      const uploadFile = async (fileKey, bucket, fieldName) => {
        if (req.files?.[fileKey]?.[0]) {
          const file = req.files[fileKey][0];
          const fileName = `${fieldName}_${applicationId}_${Date.now()}${path.extname(file.originalname)}`;
          const filePath = await uploadToStorage(bucket, fileName, file.buffer);
          docPaths[fieldName + '_path'] = filePath;
        }
      };

      await uploadFile('coverLetterPath', 'application-reports', 'cover_letter');
      await uploadFile('teachingStatement', 'application-reports', 'teaching_statement');
      await uploadFile('researchStatement', 'application-reports', 'research_statement');
      await uploadFile('cvPath', 'application-reports', 'cv');
      await uploadFile('otherPublications', 'application-reports', 'other_publications');

      if (Object.keys(docPaths).length > 0) {
        const { error: updateError } = await supabase
          .from('faculty_applications')
          .update(docPaths)
          .eq('id', applicationId);
        if (updateError) console.warn('Document path update failed:', updateError);
      }

      // Insert teaching experiences
      if (teachingExperiences.length > 0) {
        const teachingData = teachingExperiences.map(exp => ({
          application_id: applicationId,
          post: exp.teachingPost,
          institution: exp.teachingInstitution,
          start_date: exp.teachingStartDate,
          end_date: exp.teachingEndDate,
          experience: exp.teachingExperience
        }));
        const { error: teachError } = await supabase
          .from('teaching_experiences')
          .insert(teachingData);
        if (teachError) console.warn('Teaching insert failed:', teachError);
      }

      // Insert research experiences (optional)
      if (researchExperiences.length > 0) {
        const validResearch = researchExperiences.filter(exp =>
          exp.researchPost || exp.researchInstitution || exp.researchStartDate || exp.researchEndDate
        );
        if (validResearch.length > 0) {
          const researchData = validResearch.map(exp => ({
            application_id: applicationId,
            post: exp.researchPost,
            institution: exp.researchInstitution,
            start_date: exp.researchStartDate,
            end_date: exp.researchEndDate,
            experience: exp.researchExperience
          }));
          const { error: resError } = await supabase
            .from('research_experiences')
            .insert(researchData);
          if (resError) console.warn('Research insert failed:', resError);
        }
      }

      // Insert research info
      if (researchInfo.scopus_id || researchInfo.google_scholar_id) {
        const { error: infoError } = await supabase
          .from('research_info')
          .insert({
            application_id: applicationId,
            scopus_id: researchInfo.scopus_id,
            orchid_id: researchInfo.orchid_id,
            google_scholar_id: researchInfo.google_scholar_id,
            scopus_general_papers: researchInfo.scopus_general_papers || 0,
            conference_papers: researchInfo.conference_papers || 0,
            edited_books: researchInfo.edited_books || 0
          });
        if (infoError) console.warn('Research info insert failed:', infoError);
      }

      // Trigger scoring and report
      await scoringService.submitApplication(applicationId);
      await documentService.generateInitialReport(applicationId);

      res.status(201).json({
        success: true,
        message: 'Application submitted successfully',
        applicationId
      });
    } catch (error) {
      console.error('Application submission error:', error);
      res.status(500).json({
        error: error.message || 'Internal server error'
      });
    }
  }
);

export default router;
