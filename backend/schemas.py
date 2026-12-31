"""Pydantic v2 request and response schemas for NotesPulse OS."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, Field

TaskPriority = Literal["High", "Medium", "Low"]
TaskStatus = Literal["Todo", "In Progress", "Done"]
CareerStage = Literal["Saved", "Applied", "Interview", "Offer", "Rejected"]
ProjectStatus = Literal["Active", "Paused", "Completed", "Archived"]
FlashcardRating = Literal["Again", "Good", "Easy"]


# --- Daily Notes ---
class DailyNoteUpsert(BaseModel):
    raw_content: str = ""
    tags: Optional[str] = None
    ai_summary: Optional[str] = None


# --- Tasks ---
class TaskCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=240)
    category: str = Field(default="General", max_length=60)
    due_date: Optional[str] = None
    priority: TaskPriority = "Medium"
    status: TaskStatus = "Todo"
    source_note_id: Optional[int] = None


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=240)
    category: Optional[str] = Field(default=None, max_length=60)
    due_date: Optional[str] = None
    priority: Optional[TaskPriority] = None
    status: Optional[TaskStatus] = None
    source_note_id: Optional[int] = None


# --- Flashcards ---
class FlashcardCreate(BaseModel):
    document_id: int
    question: str = Field(..., min_length=1)
    answer: str = Field(..., min_length=1)


class FlashcardReview(BaseModel):
    rating: FlashcardRating


# --- Career Tracker ---
class CareerItemCreate(BaseModel):
    org_name: str = Field(..., min_length=1, max_length=160)
    role_or_track: str = Field(..., min_length=1, max_length=160)
    stage: CareerStage = "Saved"
    deadline: Optional[str] = None
    url: str = ""
    notes: str = ""
    linked_project_id: Optional[int] = None


class CareerItemUpdate(BaseModel):
    org_name: Optional[str] = Field(default=None, min_length=1, max_length=160)
    role_or_track: Optional[str] = Field(default=None, min_length=1, max_length=160)
    stage: Optional[CareerStage] = None
    deadline: Optional[str] = None
    url: Optional[str] = None
    notes: Optional[str] = None
    linked_project_id: Optional[int] = None


# --- Projects & Focus Wrap-Up ---
class ProjectCheckpoint(BaseModel):
    active_task: str = ""
    blocker: str = ""
    next_step: str = ""
    saved_at: Optional[str] = None


class ProjectCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=160)
    tech_stack: str = ""
    summary: str = ""
    pitch: str = ""
    repo_url: str = ""
    status: ProjectStatus = "Active"
    last_checkpoint: Optional[ProjectCheckpoint] = None


class ProjectUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=160)
    tech_stack: Optional[str] = None
    summary: Optional[str] = None
    pitch: Optional[str] = None
    repo_url: Optional[str] = None
    status: Optional[ProjectStatus] = None
    last_checkpoint: Optional[ProjectCheckpoint] = None


# --- Universal Event / Registration Capture ---
class EventCaptureCreate(BaseModel):
    raw_text: str = Field(..., min_length=1, max_length=4000)
    kind: Literal["auto", "career", "task", "note"] = "auto"
    url: str = ""
    deadline: Optional[str] = None
    stage: CareerStage = "Applied"
    org_name: Optional[str] = None
    role_or_track: Optional[str] = None
    linked_project_id: Optional[int] = None
