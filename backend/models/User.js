const mongoose = require("mongoose");

const ThesisRuleSchema = new mongoose.Schema({
  symbol: { type: String, required: true },
  metric: { type: String, required: true },
  direction: { type: String, enum: ["atLeast", "atMost"], required: true },
  threshold: { type: Number, required: true },
  note: { type: String, default: "", maxlength: 240 },
});

const UserSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
  },

  email: {
    type: String,
    required: true,
    unique: true,
  },

  password: {
    type: String,
    default: "",
  },

  googleId: {
    type: String,
    default: "",
  },

  authProvider: {
    type: String,
    default: "password",
  },

  policyAcceptedAt: {
    type: Date,
    default: null,
  },

  policyVersion: {
    type: String,
    default: "",
  },

  passwordResetToken: {
    type: String,
    default: "",
  },

  passwordResetExpires: {
    type: Date,
    default: null,
  },

  watchlist: {
    type: [String],
    default: [],
  },

  namedWatchlists: {
    type: Array,
    default: [],
  },

  portfolio: {
    type: Array,
    default: [],
  },

  portfolios: {
    type: Array,
    default: [],
  },

  activePortfolioId: {
    type: String,
    default: "",
  },

  projections: {
    type: Object,
    default: {},
  },

  profileSettings: {
    type: Object,
    default: {},
  },

  thesisRules: { type: [ThesisRuleSchema], default: [] },

  savedDataUpdatedAt: {
    type: Date,
    default: null,
  },
});

module.exports = mongoose.model(
  "User",
  UserSchema
);
