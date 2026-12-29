@media-upload
Feature: Uploading survey media
  As a survey admin and lead surveyor
  I want to upload the red line boundary and location photos from my photo library
  So that they are stored with the survey for everyone to see

  Scenario: Admin uploads a red line boundary and pins the lead surveyor on it
    Given an admin has set up the survey "Boundary walk" in "SW1A 1AA" with a red line boundary and lead surveyor "Alice" pinned on it
    Then the red line boundary is uploaded to Firebase Storage
    Given the admin has returned to the welcome screen
    And the admin opens the app on a different phone
    When the admin reopens the survey with their admin code
    And the admin expands "Survey setup"
    Then the survey status shows:
      | Red line boundary     | Complete |
      | Surveyors & locations | Complete |

  # The Android emulator's camera app can't fall back to the photo library.
  @ios-only
  Scenario: Lead surveyor adds the location photos from the photo library
    Given an admin has set up the survey "Boundary walk" in "SW1A 1AA" with a red line boundary and lead surveyor "Alice" pinned on it
    And the admin has returned to the welcome screen
    And the surveyor opens the app on a different phone
    When the lead surveyor "Alice" joins and enters the start weather
    And confirms their pinned location
    And adds the front view and equipment photos from the photo library
    And enters the equipment details "AudioMoth 1" and "Night camera 2"
    Then the survey setup is complete
    And the location photos are uploaded to Firebase Storage
    And the location photos carry no location, camera or other personal metadata
