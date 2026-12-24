// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT

// Names a generated script cannot use for its own things. Taken from Godot 4.7.2 (--dump-extension-api and the members of Node).

/** Words of GDScript, global functions, and everything a Node already has. */
export const TAKEN: ReadonlySet<string> = new Set((
  'AUTO_TRANSLATE_MODE_ALWAYS AUTO_TRANSLATE_MODE_DISABLED AUTO_TRANSLATE_MODE_INHERIT AutoTranslateMode CONNECT_APPEND_SOURCE_OBJECT CONNECT_DEFERRED ' +
  ' CONNECT_ONE_SHOT CONNECT_PERSIST CONNECT_REFERENCE_COUNTED Color8 ConnectFlags DUPLICATE_DEFAULT DUPLICATE_GROUPS DUPLICATE_INTERNAL_STATE ' +
  ' DUPLICATE_SCRIPTS DUPLICATE_SIGNALS DUPLICATE_USE_INSTANTIATION DuplicateFlags FLAG_PROCESS_THREAD_MESSAGES FLAG_PROCESS_THREAD_MESSAGES_ALL ' +
  ' FLAG_PROCESS_THREAD_MESSAGES_PHYSICS INF INTERNAL_MODE_BACK INTERNAL_MODE_DISABLED INTERNAL_MODE_FRONT InternalMode NAN ' +
  ' NOTIFICATION_ACCESSIBILITY_INVALIDATE NOTIFICATION_ACCESSIBILITY_UPDATE NOTIFICATION_APPLICATION_FOCUS_IN NOTIFICATION_APPLICATION_FOCUS_OUT ' +
  ' NOTIFICATION_APPLICATION_PAUSED NOTIFICATION_APPLICATION_PIP_MODE_ENTERED NOTIFICATION_APPLICATION_PIP_MODE_EXITED ' +
  ' NOTIFICATION_APPLICATION_RESUMED NOTIFICATION_CHILD_ORDER_CHANGED NOTIFICATION_CRASH NOTIFICATION_DISABLED NOTIFICATION_DRAG_BEGIN ' +
  ' NOTIFICATION_DRAG_END NOTIFICATION_EDITOR_POST_SAVE NOTIFICATION_EDITOR_PRE_SAVE NOTIFICATION_ENABLED NOTIFICATION_ENTER_TREE ' +
  ' NOTIFICATION_EXIT_TREE NOTIFICATION_EXTENSION_RELOADED NOTIFICATION_INTERNAL_PHYSICS_PROCESS NOTIFICATION_INTERNAL_PROCESS ' +
  ' NOTIFICATION_MOVED_IN_PARENT NOTIFICATION_OS_IME_UPDATE NOTIFICATION_OS_MEMORY_WARNING NOTIFICATION_PARENTED NOTIFICATION_PATH_RENAMED ' +
  ' NOTIFICATION_PAUSED NOTIFICATION_PHYSICS_PROCESS NOTIFICATION_POSTINITIALIZE NOTIFICATION_POST_ENTER_TREE NOTIFICATION_PREDELETE ' +
  ' NOTIFICATION_PROCESS NOTIFICATION_READY NOTIFICATION_RESET_PHYSICS_INTERPOLATION NOTIFICATION_SCENE_INSTANTIATED NOTIFICATION_TEXT_SERVER_CHANGED ' +
  ' NOTIFICATION_TRANSLATION_CHANGED NOTIFICATION_UNPARENTED NOTIFICATION_UNPAUSED NOTIFICATION_VP_MOUSE_ENTER NOTIFICATION_VP_MOUSE_EXIT ' +
  ' NOTIFICATION_WM_ABOUT NOTIFICATION_WM_CLOSE_REQUEST NOTIFICATION_WM_DPI_CHANGE NOTIFICATION_WM_GO_BACK_REQUEST NOTIFICATION_WM_MOUSE_ENTER ' +
  ' NOTIFICATION_WM_MOUSE_EXIT NOTIFICATION_WM_OUTPUT_MAX_LINEAR_VALUE_CHANGED NOTIFICATION_WM_POSITION_CHANGED NOTIFICATION_WM_SIZE_CHANGED ' +
  ' NOTIFICATION_WM_WINDOW_FOCUS_IN NOTIFICATION_WM_WINDOW_FOCUS_OUT PHYSICS_INTERPOLATION_MODE_INHERIT PHYSICS_INTERPOLATION_MODE_OFF ' +
  ' PHYSICS_INTERPOLATION_MODE_ON PI PROCESS_MODE_ALWAYS PROCESS_MODE_DISABLED PROCESS_MODE_INHERIT PROCESS_MODE_PAUSABLE PROCESS_MODE_WHEN_PAUSED ' +
  ' PROCESS_THREAD_GROUP_INHERIT PROCESS_THREAD_GROUP_MAIN_THREAD PROCESS_THREAD_GROUP_SUB_THREAD PhysicsInterpolationMode Process ProcessMode ' +
  ' ProcessThreadGroup ProcessThreadMessages TAU _init _process _ready abs absf absi acos acosh add_child add_sibling add_to_group add_user_signal and ' +
  ' angle_difference as asin asinh assert atan atan2 atanh atr atr_n auto_translate_mode await bezier_derivative bezier_interpolate break breakpoint ' +
  ' bytes_to_var bytes_to_var_with_objects call call_deferred call_deferred_thread_group call_thread_safe callv can_auto_translate can_process ' +
  ' can_translate_messages cancel_free ceil ceilf ceili char child_entered_tree child_exiting_tree child_order_changed clamp clampf clampi class ' +
  ' class_name connect const continue convert cos cosh create_tween cubic_interpolate cubic_interpolate_angle cubic_interpolate_angle_in_time ' +
  ' cubic_interpolate_in_time db_to_linear deg_to_rad delta dict_to_inst disconnect duplicate ease editor_description editor_description_changed ' +
  ' editor_state_changed elif else emit_signal enum error_string exp extends false find_child find_children find_parent floor floorf floori fmod for ' +
  ' fposmod free func get get_accessibility_element get_auto_translate_mode get_child get_child_count get_children get_class get_editor_description ' +
  ' get_groups get_incoming_connections get_index get_indexed get_instance_id get_last_exclusive_window get_meta get_meta_list ' +
  ' get_method_argument_count get_method_list get_multiplayer get_multiplayer_authority get_name get_node get_node_and_resource get_node_or_null ' +
  ' get_node_rpc_config get_orphan_node_ids get_owner get_parent get_path get_path_to get_physics_interpolation_mode get_physics_process_delta_time ' +
  ' get_physics_process_priority get_process_delta_time get_process_mode get_process_priority get_process_thread_group get_process_thread_group_order ' +
  ' get_process_thread_messages get_property_list get_scene_file_path get_scene_instance_load_placeholder get_script get_signal_connection_list ' +
  ' get_signal_list get_stack get_translation_domain get_tree get_tree_string get_tree_string_pretty get_viewport get_window has_connections has_meta ' +
  ' has_method has_node has_node_and_resource has_signal has_user_signal hash if in init inst_to_dict instance_from_id inverse_lerp is is_ancestor_of ' +
  ' is_blocking_signals is_class is_connected is_displayed_folded is_editable_instance is_equal_approx is_finite is_greater_than is_in_group is_inf ' +
  ' is_inside_tree is_instance_id_valid is_instance_of is_instance_valid is_multiplayer_authority is_nan is_node_ready is_part_of_edited_scene ' +
  ' is_physics_interpolated is_physics_interpolated_and_enabled is_physics_processing is_physics_processing_internal is_processing is_processing_input ' +
  ' is_processing_internal is_processing_shortcut_input is_processing_unhandled_input is_processing_unhandled_key_input is_queued_for_deletion is_same ' +
  ' is_unique_name_in_owner is_zero_approx len lerp lerp_angle lerpf linear_to_db load log match max maxf maxi min minf mini move_child move_toward ' +
  ' multiplayer name namespace nearest_po2 new not notification notify_deferred_thread_group notify_property_list_changed notify_thread_safe null or ' +
  ' ord owner pass physics_interpolation_mode pingpong posmod pow preload print print_debug print_orphan_nodes print_rich print_stack print_tree ' +
  ' print_tree_pretty print_verbose printerr printraw prints printt process_mode process_physics_priority process_priority process_thread_group ' +
  ' process_thread_group_order process_thread_messages propagate_call propagate_notification property_can_revert property_get_revert ' +
  ' property_list_changed push_error push_warning queue_accessibility_update queue_free rad_to_deg rand_from_seed randf randf_range randfn randi ' +
  ' randi_range randomize range ready remap remove_child remove_from_group remove_meta remove_user_signal renamed reparent replace_by replacing_by ' +
  ' request_ready reset_physics_interpolation return rid_allocate_id rid_from_int64 rotate_toward round roundf roundi rpc rpc_config rpc_id ' +
  ' scene_file_path script script_changed seed self set set_auto_translate_mode set_block_signals set_deferred set_deferred_thread_group ' +
  ' set_display_folded set_editable_instance set_editor_description set_indexed set_message_translation set_meta set_multiplayer_authority set_name ' +
  ' set_owner set_physics_interpolation_mode set_physics_process set_physics_process_internal set_physics_process_priority set_process ' +
  ' set_process_input set_process_internal set_process_mode set_process_priority set_process_shortcut_input set_process_thread_group ' +
  ' set_process_thread_group_order set_process_thread_messages set_process_unhandled_input set_process_unhandled_key_input set_scene_file_path ' +
  ' set_scene_instance_load_placeholder set_script set_thread_safe set_translation_domain set_translation_domain_inherited set_unique_name_in_owner ' +
  ' sign signal signf signi sin sinh smoothstep snapped snappedf snappedi sqrt static step_decimals str str_to_var super tan tanh to_string tr tr_n ' +
  ' trait tree_entered tree_exited tree_exiting true type_convert type_exists type_string typeof unique_name_in_owner update_configuration_warnings ' +
  ' var var_to_bytes var_to_bytes_with_objects var_to_str void weakref when while wrap wrapf wrapi yield').split(' '));

/** Classes, built-in types and global enums. */
export const TAKEN_TYPES: ReadonlySet<string> = new Set((
  'AABB AESContext AStar2D AStar3D AStarGrid2D AcceptDialog AccessibilityServer AimModifier3D AnimatableBody2D AnimatableBody3D AnimatedSprite2D ' +
  ' AnimatedSprite3D AnimatedTexture Animation AnimationLibrary AnimationMixer AnimationNode AnimationNodeAdd2 AnimationNodeAdd3 ' +
  ' AnimationNodeAnimation AnimationNodeBlend2 AnimationNodeBlend3 AnimationNodeBlendSpace1D AnimationNodeBlendSpace2D AnimationNodeBlendTree ' +
  ' AnimationNodeExtension AnimationNodeOneShot AnimationNodeOutput AnimationNodeStateMachine AnimationNodeStateMachinePlayback ' +
  ' AnimationNodeStateMachineTransition AnimationNodeSub2 AnimationNodeSync AnimationNodeTimeScale AnimationNodeTimeSeek AnimationNodeTransition ' +
  ' AnimationPlayer AnimationRootNode AnimationTree Area2D Area3D AreaLight3D Array ArrayMesh ArrayOccluder3D AspectRatioContainer AtlasTexture ' +
  ' AudioBusLayout AudioEffect AudioEffectAmplify AudioEffectBandLimitFilter AudioEffectBandPassFilter AudioEffectCapture AudioEffectChorus ' +
  ' AudioEffectCompressor AudioEffectDelay AudioEffectDistortion AudioEffectEQ AudioEffectEQ10 AudioEffectEQ21 AudioEffectEQ6 AudioEffectFilter ' +
  ' AudioEffectHardLimiter AudioEffectHighPassFilter AudioEffectHighShelfFilter AudioEffectInstance AudioEffectLimiter AudioEffectLowPassFilter ' +
  ' AudioEffectLowShelfFilter AudioEffectNotchFilter AudioEffectPanner AudioEffectPhaser AudioEffectPitchShift AudioEffectRecord AudioEffectReverb ' +
  ' AudioEffectSpectrumAnalyzer AudioEffectSpectrumAnalyzerInstance AudioEffectStereoEnhance AudioListener2D AudioListener3D AudioSample ' +
  ' AudioSamplePlayback AudioServer AudioStream AudioStreamGenerator AudioStreamGeneratorPlayback AudioStreamInteractive AudioStreamMP3 ' +
  ' AudioStreamMicrophone AudioStreamOggVorbis AudioStreamPlayback AudioStreamPlaybackInteractive AudioStreamPlaybackOggVorbis ' +
  ' AudioStreamPlaybackPlaylist AudioStreamPlaybackPolyphonic AudioStreamPlaybackResampled AudioStreamPlaybackSynchronized AudioStreamPlayer ' +
  ' AudioStreamPlayer2D AudioStreamPlayer3D AudioStreamPlaylist AudioStreamPolyphonic AudioStreamRandomizer AudioStreamSynchronized AudioStreamWAV ' +
  ' AwaitTweener BackBufferCopy BaseButton BaseMaterial3D Basis BitMap BlitMaterial Bone2D BoneAttachment3D BoneConstraint3D BoneMap ' +
  ' BoneTwistDisperser3D BoxContainer BoxMesh BoxOccluder3D BoxShape3D Button ButtonGroup CCDIK3D CPUParticles2D CPUParticles3D CSGBox3D CSGCombiner3D ' +
  ' CSGCylinder3D CSGMesh3D CSGPolygon3D CSGPrimitive3D CSGShape3D CSGSphere3D CSGTorus3D Callable CallbackTweener Camera2D Camera3D CameraAttributes ' +
  ' CameraAttributesPhysical CameraAttributesPractical CameraFeed CameraServer CameraTexture CanvasGroup CanvasItem CanvasItemMaterial CanvasLayer ' +
  ' CanvasModulate CanvasTexture CapsuleMesh CapsuleShape2D CapsuleShape3D CenterContainer ChainIK3D CharFXTransform CharacterBody2D CharacterBody3D ' +
  ' CheckBox CheckButton CircleShape2D ClassDB ClockDirection CodeEdit CodeHighlighter CollisionObject2D CollisionObject3D CollisionPolygon2D ' +
  ' CollisionPolygon3D CollisionShape2D CollisionShape3D Color ColorPalette ColorPicker ColorPickerButton ColorRect Compositor CompositorEffect ' +
  ' CompressedCubemap CompressedCubemapArray CompressedTexture2D CompressedTexture2DArray CompressedTexture3D CompressedTextureLayered ' +
  ' ConcavePolygonShape2D ConcavePolygonShape3D ConeTwistJoint3D ConfigFile ConfirmationDialog Container Control ConvertTransformModifier3D ' +
  ' ConvexPolygonShape2D ConvexPolygonShape3D CopyTransformModifier3D Corner Crypto CryptoKey Cubemap CubemapArray Curve Curve2D Curve3D CurveTexture ' +
  ' CurveXYZTexture CylinderMesh CylinderShape3D DPITexture DTLSServer DampedSpringJoint2D Decal Dictionary DirAccess DirectionalLight2D ' +
  ' DirectionalLight3D DisplayServer DrawableTexture2D ENetConnection ENetMultiplayerPeer ENetPacketPeer EditorCommandPalette EditorContextMenuPlugin ' +
  ' EditorDebuggerPlugin EditorDebuggerSession EditorDock EditorExportPlatform EditorExportPlatformAndroid EditorExportPlatformAppleEmbedded ' +
  ' EditorExportPlatformExtension EditorExportPlatformIOS EditorExportPlatformLinuxBSD EditorExportPlatformMacOS EditorExportPlatformPC ' +
  ' EditorExportPlatformVisionOS EditorExportPlatformWeb EditorExportPlatformWindows EditorExportPlugin EditorExportPreset EditorFeatureProfile ' +
  ' EditorFileDialog EditorFileSystem EditorFileSystemDirectory EditorFileSystemImportFormatSupportQuery EditorImportPlugin EditorInspector ' +
  ' EditorInspectorPlugin EditorInterface EditorNode3DGizmo EditorNode3DGizmoPlugin EditorPaths EditorPlugin EditorProperty ' +
  ' EditorResourceConversionPlugin EditorResourcePicker EditorResourcePreview EditorResourcePreviewGenerator EditorResourceTooltipPlugin ' +
  ' EditorSceneFormatImporter EditorSceneFormatImporterBlend EditorSceneFormatImporterFBX2GLTF EditorSceneFormatImporterGLTF ' +
  ' EditorSceneFormatImporterUFBX EditorScenePostImport EditorScenePostImportPlugin EditorScript EditorScriptPicker EditorSelection EditorSettings ' +
  ' EditorSpinSlider EditorSyntaxHighlighter EditorToaster EditorTranslationParserPlugin EditorUndoRedoManager EditorVCSInterface EncodedObjectAsID ' +
  ' Engine EngineDebugger EngineProfiler Environment Error EulerOrder Expression ExternalTexture FABRIK3D FBXDocument FBXState FastNoiseLite ' +
  ' FileAccess FileDialog FileSystemDock FlowContainer FogMaterial FogVolume FoldableContainer FoldableGroup Font FontFile FontVariation ' +
  ' FramebufferCacheRD GDExtension GDExtensionManager GDScript GDScriptLanguageProtocol GDScriptSyntaxHighlighter GDScriptTextDocument ' +
  ' GDScriptWorkspace GLTFAccessor GLTFAnimation GLTFBufferView GLTFCamera GLTFDocument GLTFDocumentExtension GLTFDocumentExtensionConvertImporterMesh ' +
  ' GLTFLight GLTFMesh GLTFNode GLTFObjectModelProperty GLTFPhysicsBody GLTFPhysicsShape GLTFSkeleton GLTFSkin GLTFSpecGloss GLTFState GLTFTexture ' +
  ' GLTFTextureSampler GPUParticles2D GPUParticles3D GPUParticlesAttractor3D GPUParticlesAttractorBox3D GPUParticlesAttractorSphere3D ' +
  ' GPUParticlesAttractorVectorField3D GPUParticlesCollision3D GPUParticlesCollisionBox3D GPUParticlesCollisionHeightField3D ' +
  ' GPUParticlesCollisionSDF3D GPUParticlesCollisionSphere3D Generic6DOFJoint3D Geometry2D Geometry3D GeometryInstance3D GodotInstance Gradient ' +
  ' GradientTexture1D GradientTexture2D GraphEdit GraphElement GraphFrame GraphNode GridContainer GridMap GridMapEditorPlugin GrooveJoint2D ' +
  ' HBoxContainer HFlowContainer HMACContext HScrollBar HSeparator HSlider HSplitContainer HTTPClient HTTPRequest HashingContext HeightMapShape3D ' +
  ' HingeJoint3D HorizontalAlignment IKModifier3D IP Image ImageFormatLoader ImageFormatLoaderExtension ImageTexture ImageTexture3D ' +
  ' ImageTextureLayered ImmediateMesh ImporterMesh ImporterMeshInstance3D InlineAlignment Input InputEvent InputEventAction InputEventFromWindow ' +
  ' InputEventGesture InputEventJoypadButton InputEventJoypadMotion InputEventKey InputEventMIDI InputEventMagnifyGesture InputEventMouse ' +
  ' InputEventMouseButton InputEventMouseMotion InputEventPanGesture InputEventScreenDrag InputEventScreenTouch InputEventShortcut ' +
  ' InputEventWithModifiers InputMap InstancePlaceholder IntervalTweener ItemList IterateIK3D JNISingleton JSON JSONRPC JacobianIK3D JavaClass ' +
  ' JavaClassWrapper JavaObject JavaScriptBridge JavaScriptObject Joint2D Joint3D JointLimitation3D JointLimitationCone3D JoyAxis JoyButton Key ' +
  ' KeyLocation KeyModifierMask KinematicCollision2D KinematicCollision3D Label Label3D LabelSettings Light2D Light3D LightOccluder2D LightmapGI ' +
  ' LightmapGIData LightmapProbe Lightmapper LightmapperRD LimitAngularVelocityModifier3D Line2D LineEdit LinkButton Logger LookAtModifier3D ' +
  ' MIDIMessage MainLoop MarginContainer Marker2D Marker3D Marshalls Material MenuBar MenuButton Mesh MeshConvexDecompositionSettings MeshDataTool ' +
  ' MeshInstance2D MeshInstance3D MeshLibrary MeshTexture MethodFlags MethodTweener MissingNode MissingResource MobileVRInterface ModifierBoneTarget3D ' +
  ' MouseButton MouseButtonMask MovieWriter MultiMesh MultiMeshInstance2D MultiMeshInstance3D MultiplayerAPI MultiplayerAPIExtension MultiplayerPeer ' +
  ' MultiplayerPeerExtension MultiplayerSpawner MultiplayerSynchronizer Mutex NativeMenu NavigationAgent2D NavigationAgent3D NavigationLink2D ' +
  ' NavigationLink3D NavigationMesh NavigationMeshGenerator NavigationMeshSourceGeometryData2D NavigationMeshSourceGeometryData3D NavigationObstacle2D ' +
  ' NavigationObstacle3D NavigationPathQueryParameters2D NavigationPathQueryParameters3D NavigationPathQueryResult2D NavigationPathQueryResult3D ' +
  ' NavigationPolygon NavigationRegion2D NavigationRegion3D NavigationServer2D NavigationServer2DManager NavigationServer3D NavigationServer3DManager ' +
  ' Nil NinePatchRect Node Node2D Node3D Node3DGizmo NodePath Noise NoiseTexture2D NoiseTexture3D ORMMaterial3D OS Object Occluder3D ' +
  ' OccluderInstance3D OccluderPolygon2D OfflineMultiplayerPeer OggPacketSequence OggPacketSequencePlayback OmniLight3D OpenXRAPIExtension ' +
  ' OpenXRAction OpenXRActionBindingModifier OpenXRActionMap OpenXRActionSet OpenXRAnalogThresholdModifier OpenXRAnchorTracker ' +
  ' OpenXRAndroidThreadSettingsExtension OpenXRBindingModifier OpenXRBindingModifierEditor OpenXRCompositionLayer OpenXRCompositionLayerCylinder ' +
  ' OpenXRCompositionLayerEquirect OpenXRCompositionLayerQuad OpenXRDpadBindingModifier OpenXRExtensionWrapper OpenXRExtensionWrapperExtension ' +
  ' OpenXRFrameSynthesisExtension OpenXRFutureExtension OpenXRFutureResult OpenXRHand OpenXRHapticBase OpenXRHapticVibration OpenXRIPBinding ' +
  ' OpenXRIPBindingModifier OpenXRInteractionProfile OpenXRInteractionProfileEditor OpenXRInteractionProfileEditorBase ' +
  ' OpenXRInteractionProfileMetadata OpenXRInterface OpenXRMarkerTracker OpenXRPlaneTracker OpenXRRenderModel OpenXRRenderModelExtension ' +
  ' OpenXRRenderModelManager OpenXRSpatialAnchorCapability OpenXRSpatialCapabilityConfigurationAnchor OpenXRSpatialCapabilityConfigurationAprilTag ' +
  ' OpenXRSpatialCapabilityConfigurationAruco OpenXRSpatialCapabilityConfigurationBaseHeader OpenXRSpatialCapabilityConfigurationMicroQrCode ' +
  ' OpenXRSpatialCapabilityConfigurationPlaneTracking OpenXRSpatialCapabilityConfigurationQrCode OpenXRSpatialComponentAnchorList ' +
  ' OpenXRSpatialComponentBounded2DList OpenXRSpatialComponentBounded3DList OpenXRSpatialComponentData OpenXRSpatialComponentMarkerList ' +
  ' OpenXRSpatialComponentMesh2DList OpenXRSpatialComponentMesh3DList OpenXRSpatialComponentParentList OpenXRSpatialComponentPersistenceList ' +
  ' OpenXRSpatialComponentPlaneAlignmentList OpenXRSpatialComponentPlaneSemanticLabelList OpenXRSpatialComponentPolygon2DList ' +
  ' OpenXRSpatialContextPersistenceConfig OpenXRSpatialEntityExtension OpenXRSpatialEntityTracker OpenXRSpatialMarkerTrackingCapability ' +
  ' OpenXRSpatialPlaneTrackingCapability OpenXRSpatialQueryResultData OpenXRStructureBase OpenXRVisibilityMask OptimizedTranslation OptionButton ' +
  ' Orientation PCKPacker PackedByteArray PackedColorArray PackedDataContainer PackedDataContainerRef PackedFloat32Array PackedFloat64Array ' +
  ' PackedInt32Array PackedInt64Array PackedScene PackedStringArray PackedVector2Array PackedVector3Array PackedVector4Array PacketPeer PacketPeerDTLS ' +
  ' PacketPeerExtension PacketPeerStream PacketPeerUDP Panel PanelContainer PanoramaSkyMaterial Parallax2D ParallaxBackground ParallaxLayer ' +
  ' ParticleProcessMaterial Path2D Path3D PathFollow2D PathFollow3D Performance PhysicalBone2D PhysicalBone3D PhysicalBoneSimulator3D ' +
  ' PhysicalSkyMaterial PhysicsBody2D PhysicsBody3D PhysicsDirectBodyState2D PhysicsDirectBodyState2DExtension PhysicsDirectBodyState3D ' +
  ' PhysicsDirectBodyState3DExtension PhysicsDirectSpaceState2D PhysicsDirectSpaceState2DExtension PhysicsDirectSpaceState3D ' +
  ' PhysicsDirectSpaceState3DExtension PhysicsMaterial PhysicsPointQueryParameters2D PhysicsPointQueryParameters3D PhysicsRayQueryParameters2D ' +
  ' PhysicsRayQueryParameters3D PhysicsServer2D PhysicsServer2DExtension PhysicsServer2DManager PhysicsServer3D PhysicsServer3DExtension ' +
  ' PhysicsServer3DManager PhysicsServer3DRenderingServerHandler PhysicsShapeQueryParameters2D PhysicsShapeQueryParameters3D ' +
  ' PhysicsTestMotionParameters2D PhysicsTestMotionParameters3D PhysicsTestMotionResult2D PhysicsTestMotionResult3D PinJoint2D PinJoint3D ' +
  ' PlaceholderCubemap PlaceholderCubemapArray PlaceholderMaterial PlaceholderMesh PlaceholderTexture2D PlaceholderTexture2DArray PlaceholderTexture3D ' +
  ' PlaceholderTextureLayered Plane PlaneMesh PointLight2D PointMesh Polygon2D PolygonOccluder3D PolygonPathFinder Popup PopupMenu PopupPanel ' +
  ' PortableCompressedTexture2D PrimitiveMesh PrismMesh ProceduralSkyMaterial ProgressBar ProjectSettings Projection PropertyHint PropertyTweener ' +
  ' PropertyUsageFlags QuadMesh QuadOccluder3D Quaternion R RDAccelerationStructureGeometry RDAccelerationStructureInstance RDAttachmentFormat ' +
  ' RDFramebufferPass RDHitGroup RDPipelineColorBlendState RDPipelineColorBlendStateAttachment RDPipelineDepthStencilState RDPipelineMultisampleState ' +
  ' RDPipelineRasterizationState RDPipelineShader RDPipelineSpecializationConstant RDSamplerState RDShaderFile RDShaderSPIRV RDShaderSource ' +
  ' RDTextureFormat RDTextureView RDUniform RDVertexAttribute RID RandomNumberGenerator Range RayCast2D RayCast3D Rect2 Rect2i RectangleShape2D ' +
  ' RefCounted ReferenceRect ReflectionProbe RegEx RegExMatch RemoteTransform2D RemoteTransform3D RenderData RenderDataExtension RenderDataRD ' +
  ' RenderSceneBuffers RenderSceneBuffersConfiguration RenderSceneBuffersExtension RenderSceneBuffersRD RenderSceneData RenderSceneDataExtension ' +
  ' RenderSceneDataRD RenderingDevice RenderingServer Resource ResourceFormatLoader ResourceFormatSaver ResourceImporter ResourceImporterBMFont ' +
  ' ResourceImporterBitMap ResourceImporterCSVTranslation ResourceImporterDynamicFont ResourceImporterImage ResourceImporterImageFont ' +
  ' ResourceImporterLayeredTexture ResourceImporterMP3 ResourceImporterOBJ ResourceImporterOggVorbis ResourceImporterSVG ResourceImporterScene ' +
  ' ResourceImporterShaderFile ResourceImporterTexture ResourceImporterTextureAtlas ResourceImporterWAV ResourceLoader ResourcePreloader ResourceSaver ' +
  ' ResourceUID RetargetModifier3D RibbonTrailMesh RichTextEffect RichTextLabel RigidBody2D RigidBody3D RootMotionView SceneMultiplayer ' +
  ' SceneReplicationConfig SceneState SceneTree SceneTreeTimer Script ScriptBacktrace ScriptCreateDialog ScriptEditor ScriptEditorBase ScriptExtension ' +
  ' ScriptLanguage ScriptLanguageExtension ScrollBar ScrollContainer SegmentShape2D Semaphore SeparationRayShape2D SeparationRayShape3D Separator ' +
  ' Shader ShaderGlobalsOverride ShaderInclude ShaderIncludeDB ShaderMaterial Shape2D Shape3D ShapeCast2D ShapeCast3D Shortcut Side Signal Skeleton2D ' +
  ' Skeleton3D SkeletonIK3D SkeletonModification2D SkeletonModification2DCCDIK SkeletonModification2DFABRIK SkeletonModification2DJiggle ' +
  ' SkeletonModification2DLookAt SkeletonModification2DPhysicalBones SkeletonModification2DStackHolder SkeletonModification2DTwoBoneIK ' +
  ' SkeletonModificationStack2D SkeletonModifier3D SkeletonProfile SkeletonProfileHumanoid Skin SkinReference Sky Slider SliderJoint3D SocketServer ' +
  ' SoftBody3D SphereMesh SphereOccluder3D SphereShape3D SpinBox SplineIK3D SplitContainer SpotLight3D SpringArm3D SpringBoneCollision3D ' +
  ' SpringBoneCollisionCapsule3D SpringBoneCollisionPlane3D SpringBoneCollisionSphere3D SpringBoneSimulator3D Sprite2D Sprite3D SpriteBase3D ' +
  ' SpriteFrames StandardMaterial3D StaticBody2D StaticBody3D StatusIndicator StreamPeer StreamPeerBuffer StreamPeerExtension StreamPeerGZIP ' +
  ' StreamPeerSocket StreamPeerTCP StreamPeerTLS StreamPeerUDS String StringName StyleBox StyleBoxEmpty StyleBoxFlat StyleBoxLine StyleBoxTexture ' +
  ' SubViewport SubViewportContainer SubtweenTweener SurfaceTool SyntaxHighlighter SystemFont TCPServer TLSOptions TabBar TabContainer TextEdit ' +
  ' TextLine TextMesh TextParagraph TextServer TextServerAdvanced TextServerDummy TextServerExtension TextServerManager Texture Texture2D ' +
  ' Texture2DArray Texture2DArrayRD Texture2DRD Texture3D Texture3DRD TextureButton TextureCubemapArrayRD TextureCubemapRD TextureLayered ' +
  ' TextureLayeredRD TextureProgressBar TextureRect Theme ThemeDB Thread TileData TileMap TileMapLayer TileMapPattern TileSet TileSetAtlasSource ' +
  ' TileSetScenesCollectionSource TileSetSource Time Timer TorusMesh TouchScreenButton Transform2D Transform3D Translation TranslationDomain ' +
  ' TranslationServer Tree TreeItem TriangleMesh TubeTrailMesh Tween Tweener TwoBoneIK3D UDPServer UDSServer UPNP UPNPDevice UndoRedo ' +
  ' UniformSetCacheRD VBoxContainer VFlowContainer VScrollBar VSeparator VSlider VSplitContainer Variant Variant.Operator Variant.Type Vector2 ' +
  ' Vector2i Vector3 Vector3i Vector4 Vector4i VehicleBody3D VehicleWheel3D VerticalAlignment VideoStream VideoStreamPlayback VideoStreamPlayer ' +
  ' VideoStreamTheora Viewport ViewportTexture VirtualJoystick VisibleOnScreenEnabler2D VisibleOnScreenEnabler3D VisibleOnScreenNotifier2D ' +
  ' VisibleOnScreenNotifier3D VisualInstance3D VisualShader VisualShaderNode VisualShaderNodeBillboard VisualShaderNodeBooleanConstant ' +
  ' VisualShaderNodeBooleanParameter VisualShaderNodeClamp VisualShaderNodeColorConstant VisualShaderNodeColorFunc VisualShaderNodeColorOp ' +
  ' VisualShaderNodeColorParameter VisualShaderNodeComment VisualShaderNodeCompare VisualShaderNodeConstant VisualShaderNodeCubemap ' +
  ' VisualShaderNodeCubemapParameter VisualShaderNodeCurveTexture VisualShaderNodeCurveXYZTexture VisualShaderNodeCustom ' +
  ' VisualShaderNodeDerivativeFunc VisualShaderNodeDeterminant VisualShaderNodeDistanceFade VisualShaderNodeDotProduct VisualShaderNodeExpression ' +
  ' VisualShaderNodeFaceForward VisualShaderNodeFloatConstant VisualShaderNodeFloatFunc VisualShaderNodeFloatOp VisualShaderNodeFloatParameter ' +
  ' VisualShaderNodeFrame VisualShaderNodeFresnel VisualShaderNodeGlobalExpression VisualShaderNodeGroupBase VisualShaderNodeIf VisualShaderNodeInput ' +
  ' VisualShaderNodeIntConstant VisualShaderNodeIntFunc VisualShaderNodeIntOp VisualShaderNodeIntParameter VisualShaderNodeIs ' +
  ' VisualShaderNodeLinearSceneDepth VisualShaderNodeMix VisualShaderNodeMultiplyAdd VisualShaderNodeOuterProduct VisualShaderNodeOutput ' +
  ' VisualShaderNodeParameter VisualShaderNodeParameterRef VisualShaderNodeParticleAccelerator VisualShaderNodeParticleBoxEmitter ' +
  ' VisualShaderNodeParticleConeVelocity VisualShaderNodeParticleEmit VisualShaderNodeParticleEmitter VisualShaderNodeParticleMeshEmitter ' +
  ' VisualShaderNodeParticleMultiplyByAxisAngle VisualShaderNodeParticleOutput VisualShaderNodeParticleRandomness VisualShaderNodeParticleRingEmitter ' +
  ' VisualShaderNodeParticleSphereEmitter VisualShaderNodeProximityFade VisualShaderNodeRandomRange VisualShaderNodeRemap VisualShaderNodeReroute ' +
  ' VisualShaderNodeResizableBase VisualShaderNodeRotationByAxis VisualShaderNodeSDFRaymarch VisualShaderNodeSDFToScreenUV VisualShaderNodeSample3D ' +
  ' VisualShaderNodeScreenNormalWorldSpace VisualShaderNodeScreenUVToSDF VisualShaderNodeSmoothStep VisualShaderNodeStep VisualShaderNodeSwitch ' +
  ' VisualShaderNodeTexture VisualShaderNodeTexture2DArray VisualShaderNodeTexture2DArrayParameter VisualShaderNodeTexture2DParameter ' +
  ' VisualShaderNodeTexture3D VisualShaderNodeTexture3DParameter VisualShaderNodeTextureParameter VisualShaderNodeTextureParameterTriplanar ' +
  ' VisualShaderNodeTextureSDF VisualShaderNodeTextureSDFNormal VisualShaderNodeTransformCompose VisualShaderNodeTransformConstant ' +
  ' VisualShaderNodeTransformDecompose VisualShaderNodeTransformFunc VisualShaderNodeTransformOp VisualShaderNodeTransformParameter ' +
  ' VisualShaderNodeTransformVecMult VisualShaderNodeUIntConstant VisualShaderNodeUIntFunc VisualShaderNodeUIntOp VisualShaderNodeUIntParameter ' +
  ' VisualShaderNodeUVFunc VisualShaderNodeUVPolarCoord VisualShaderNodeVarying VisualShaderNodeVaryingGetter VisualShaderNodeVaryingSetter ' +
  ' VisualShaderNodeVec2Constant VisualShaderNodeVec2Parameter VisualShaderNodeVec3Constant VisualShaderNodeVec3Parameter VisualShaderNodeVec4Constant ' +
  ' VisualShaderNodeVec4Parameter VisualShaderNodeVectorBase VisualShaderNodeVectorCompose VisualShaderNodeVectorDecompose ' +
  ' VisualShaderNodeVectorDistance VisualShaderNodeVectorFunc VisualShaderNodeVectorLen VisualShaderNodeVectorOp VisualShaderNodeVectorRefract ' +
  ' VisualShaderNodeWorldPositionFromDepth VoxelGI VoxelGIData WeakRef WebRTCDataChannel WebRTCDataChannelExtension WebRTCMultiplayerPeer ' +
  ' WebRTCPeerConnection WebRTCPeerConnectionExtension WebSocketMultiplayerPeer WebSocketPeer WebXRInterface Window WorkerThreadPool World2D World3D ' +
  ' WorldBoundaryShape2D WorldBoundaryShape3D WorldEnvironment X509Certificate XMLParser XRAnchor3D XRBodyModifier3D XRBodyTracker XRCamera3D ' +
  ' XRController3D XRControllerTracker XRFaceModifier3D XRFaceTracker XRHandModifier3D XRHandTracker XRInterface XRInterfaceExtension XRNode3D ' +
  ' XROrigin3D XRPose XRPositionalTracker XRServer XRTracker XRVRS ZIPPacker ZIPReader bool float int').split(' '));
